"""Турниры: регистрация, расписание по круговой системе, неявки, очки, места."""

from itertools import combinations

import psycopg
import pytest

from viruses.errors import Conflict

from .helpers import make_map, make_tournament, make_user, play_round, round_games, users


@pytest.fixture
def organizer(db):
    return make_user(db, "organizer")


@pytest.fixture
def pool_map(db):
    return make_map(db, size=12)


def all_games(db, tournament):
    return db.fetch_all(
        "SELECT g.*, r.number FROM games g JOIN rounds r ON r.id = g.round_id"
        " WHERE r.tournament_id = %s ORDER BY r.number, g.id", (tournament,))


# ---------------------------------------------------------------- регистрация

def test_register_and_unregister(db, organizer, pool_map):
    players = users(db, 2)
    tid = make_tournament(db, organizer, players, [pool_map])
    assert db.scalar("SELECT count(*) FROM participations WHERE tournament_id = %s", (tid,)) == 2
    db.execute("SELECT unregister_participant(%s, %s)", (tid, players[0]))
    assert db.scalar("SELECT count(*) FROM participations WHERE tournament_id = %s", (tid,)) == 1


def test_register_twice_and_over_limit(db, organizer, pool_map):
    players = users(db, 5)
    tid = make_tournament(db, organizer, players[:4], [pool_map], max_players=4)
    with pytest.raises(Conflict, match="уже зарегистрированы"):
        db.execute("SELECT register_participant(%s, %s)", (tid, players[0]))
    with pytest.raises(Conflict, match="Мест на турнире не осталось"):
        db.execute("SELECT register_participant(%s, %s)", (tid, players[4]))


def test_players_range_check(db, organizer):
    with pytest.raises(psycopg.errors.CheckViolation):
        make_tournament(db, organizer, [], min_players=3)
    with pytest.raises(psycopg.errors.CheckViolation):
        make_tournament(db, organizer, [], min_players=6, max_players=5)


def test_tournament_maps_only_active_pool(db, organizer, pool_map):
    random_map = make_map(db, kind="random")
    with pytest.raises(Conflict, match="активные карты пула"):
        make_tournament(db, organizer, [], [random_map])


# ---------------------------------------------------------------- запуск и расписание

def test_not_enough_players_cancels(db, organizer, pool_map):
    tid = make_tournament(db, organizer, users(db, 3), [pool_map], min_players=4)
    assert db.scalar("SELECT start_tournament(%s)", (tid,)) is False
    assert db.scalar("SELECT status FROM tournaments WHERE id = %s", (tid,)) == "cancelled"
    assert db.scalar("SELECT count(*) FROM rounds") == 0


@pytest.mark.parametrize("count", [4, 5, 6, 7, 16])
def test_round_robin_schedule(db, organizer, pool_map, count):
    players = users(db, count)
    tid = make_tournament(db, organizer, players, [pool_map])
    assert db.scalar("SELECT start_tournament(%s)", (tid,)) is True

    rounds = count - 1 if count % 2 == 0 else count
    assert db.scalar("SELECT count(*) FROM rounds WHERE tournament_id = %s", (tid,)) == rounds
    games = all_games(db, tid)
    # Каждая пара встречается ровно один раз.
    pairs = sorted(tuple(sorted((g["blue_id"], g["red_id"]))) for g in games)
    assert pairs == sorted(combinations(sorted(players), 2))
    # В туре каждый играет не больше одной партии; при нечётном числе один свободен.
    for number in range(1, rounds + 1):
        in_round = [p for g in games if g["number"] == number for p in (g["blue_id"], g["red_id"])]
        assert len(in_round) == len(set(in_round)) == count - count % 2
    assert all(g["status"] == "scheduled" for g in games)
    # При нечётном числе каждый свободен ровно в одном туре.
    if count % 2:
        for p in players:
            played = {g["number"] for g in games if p in (g["blue_id"], g["red_id"])}
            assert len(played) == rounds - 1
    # Начался только первый тур.
    started = db.fetch_all("SELECT number FROM rounds WHERE tournament_id = %s AND starts_at IS NOT NULL", (tid,))
    assert [r["number"] for r in started] == [1]


def test_sixteen_players_give_120_games(db, organizer, pool_map):
    tid = make_tournament(db, organizer, users(db, 16), [pool_map])
    db.scalar("SELECT start_tournament(%s)", (tid,))
    assert len(all_games(db, tid)) == 120


def test_parameters_frozen_after_start(db, organizer, pool_map):
    tid = make_tournament(db, organizer, users(db, 4), [pool_map])
    db.scalar("SELECT start_tournament(%s)", (tid,))
    with pytest.raises(Conflict, match="только до его начала"):
        db.execute("UPDATE tournaments SET name = 'Другое' WHERE id = %s", (tid,))
    with pytest.raises(Conflict, match="Регистрация на турнир закрыта"):
        db.execute("SELECT register_participant(%s, %s)", (tid, make_user(db, "late")))
    with pytest.raises(Conflict, match="только до начала"):
        db.execute("SELECT unregister_participant(%s, %s)", (tid, db.scalar("SELECT min(user_id) FROM participations")))
    with pytest.raises(Conflict, match="Недопустимый переход"):
        db.execute("UPDATE tournaments SET status = 'registration' WHERE id = %s", (tid,))


# ---------------------------------------------------------------- карта турнирной партии

def test_tournament_game_map_must_be_from_set(db, organizer, pool_map):
    tid = make_tournament(db, organizer, users(db, 4), [pool_map], random_map_size=10)
    db.scalar("SELECT start_tournament(%s)", (tid,))
    game = round_games(db, tid, 1)[0]["id"]
    db.execute("UPDATE games SET status = 'map_choice' WHERE id = %s", (game,))

    with pytest.raises(Conflict, match="не входит в набор"):
        db.execute("SELECT start_game(%s, %s)", (game, make_map(db, size=12, name="Чужая")))
    with pytest.raises(Conflict, match="не входит в набор"):
        db.execute("SELECT start_game(%s, %s)", (game, make_map(db, size=12, kind="random")))
    db.execute("SELECT start_game(%s, %s)", (game, make_map(db, size=10, kind="random")))
    assert db.scalar("SELECT initial_time FROM games WHERE id = %s", (game,)) == 120


def test_tournament_game_players_must_participate(db, organizer, pool_map):
    tid = make_tournament(db, organizer, users(db, 4), [pool_map])
    db.scalar("SELECT start_tournament(%s)", (tid,))
    round_id = db.scalar("SELECT id FROM rounds WHERE tournament_id = %s AND number = 2", (tid,))
    stranger = make_user(db, "stranger")
    with pytest.raises(Conflict, match="участниками турнира"):
        db.execute("INSERT INTO games (blue_id, red_id, round_id, status) VALUES (%s, %s, %s, 'scheduled')",
                   (stranger, organizer, round_id))


# ---------------------------------------------------------------- очки, туры, места

def test_points_next_round_and_final_places(db, organizer, pool_map):
    players = users(db, 4)
    tid = make_tournament(db, organizer, players, [pool_map])
    db.scalar("SELECT start_tournament(%s)", (tid,))

    play_round(db, tid, 1, result="blue")
    started = db.scalar("SELECT starts_at FROM rounds WHERE tournament_id = %s AND number = 2", (tid,))
    assert started is not None
    assert db.scalar("SELECT sum(points) FROM participations WHERE tournament_id = %s", (tid,)) == 2

    play_round(db, tid, 2, result="draw")
    play_round(db, tid, 3, result="red")

    assert db.scalar("SELECT status FROM tournaments WHERE id = %s", (tid,)) == "finished"
    # 6 партий — 6 очков; места заданы у всех.
    assert db.scalar("SELECT sum(points) FROM participations WHERE tournament_id = %s", (tid,)) == 6
    assert db.scalar("SELECT count(place) FROM participations WHERE tournament_id = %s", (tid,)) == 4
    # Очки участника равны сумме очков за его партии (условие 9).
    mismatched = db.scalar("""
        SELECT count(*) FROM participations p
        WHERE p.tournament_id = %s AND p.points <> (
            SELECT coalesce(sum(player_points(g.result, g.end_reason, g.blue_id = p.user_id)), 0)
            FROM games g JOIN rounds r ON r.id = g.round_id
            WHERE r.tournament_id = p.tournament_id AND p.user_id IN (g.blue_id, g.red_id))
    """, (tid,))
    assert mismatched == 0


def test_berger_breaks_ties(db, organizer, pool_map):
    # a побеждает b, b побеждает c, c побеждает a; все обыгрывают d.
    a, b, c, d = (make_user(db, n) for n in ("aaa", "bbb", "ccc", "ddd"))
    tid = make_tournament(db, organizer, [a, b, c, d], [pool_map])
    db.scalar("SELECT start_tournament(%s)", (tid,))
    winners = {frozenset((a, b)): a, frozenset((b, c)): b, frozenset((a, c)): c,
               frozenset((a, d)): a, frozenset((b, d)): b, frozenset((c, d)): c}
    for number in (1, 2, 3):
        for game in round_games(db, tid, number):
            winner = winners[frozenset((game["blue_id"], game["red_id"]))]
            db.execute("UPDATE games SET status = 'map_choice' WHERE id = %s", (game["id"],))
            db.execute("SELECT start_game(%s, %s)", (game["id"], pool_map))
            result = "blue" if winner == game["blue_id"] else "red"
            db.fetch_all("SELECT * FROM finish_game(%s, %s, 'position')", (game["id"], result))

    table = db.fetch_all("SELECT * FROM tournament_standings(%s)", (tid,))
    # У a, b, c по 2 очка, коэффициент Бергера одинаков (2 + 0) → делят 1-е место.
    assert [(r["user_id"], float(r["points"]), float(r["berger"]), r["place"]) for r in table] == [
        (a, 2, 2, 1), (b, 2, 2, 1), (c, 2, 2, 1), (d, 0, 0, 4)]


def test_no_show(db, organizer, pool_map):
    players = users(db, 4)
    tid = make_tournament(db, organizer, players, [pool_map])
    db.scalar("SELECT start_tournament(%s)", (tid,))
    first, second = round_games(db, tid, 1)
    ratings_before = db.fetch_all("SELECT id, rating FROM users ORDER BY id")

    db.execute("SELECT record_no_show(%s, true, false)", (first["id"],))
    db.execute("SELECT record_no_show(%s, true, true)", (second["id"],))

    row = db.fetch_one("SELECT * FROM games WHERE id = %s", (first["id"],))
    assert (row["status"], row["result"], row["end_reason"]) == ("not_played", "red", "no_show")
    points = {r["user_id"]: float(r["points"]) for r in db.fetch_all("SELECT * FROM participations")}
    assert points == {first["red_id"]: 1, first["blue_id"]: 0, second["blue_id"]: 0, second["red_id"]: 0}
    # Рейтинг не меняется, записей об изменении рейтинга нет.
    assert db.fetch_all("SELECT id, rating FROM users ORDER BY id") == ratings_before
    assert db.scalar("SELECT count(*) FROM rating_changes") == 0
    # Тур завершён — начался второй.
    assert db.scalar("SELECT starts_at FROM rounds WHERE tournament_id = %s AND number = 2", (tid,)) is not None


def test_cancelled_tournament_does_not_advance(db, organizer, pool_map):
    tid = make_tournament(db, organizer, users(db, 4), [pool_map])
    db.scalar("SELECT start_tournament(%s)", (tid,))
    db.execute("UPDATE tournaments SET status = 'cancelled' WHERE id = %s", (tid,))
    for game in round_games(db, tid, 1):
        db.execute("SELECT record_no_show(%s, true, false)", (game["id"],))
    assert db.scalar("SELECT starts_at FROM rounds WHERE tournament_id = %s AND number = 2", (tid,)) is None


def test_concurrent_finish_of_last_games_starts_next_round(db, organizer, pool_map):
    """Две последние партии тура завершаются одновременно — следующий тур всё равно начинается."""
    from concurrent.futures import ThreadPoolExecutor

    tid = make_tournament(db, organizer, users(db, 4), [pool_map])
    db.scalar("SELECT start_tournament(%s)", (tid,))
    games = round_games(db, tid, 1)
    for game in games:
        db.execute("UPDATE games SET status = 'map_choice' WHERE id = %s", (game["id"],))
        db.execute("SELECT start_game(%s, %s)", (game["id"], pool_map))

    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(lambda g: db.fetch_all("SELECT * FROM finish_game(%s, 'blue', 'position')", (g["id"],)),
                      games))
    assert db.scalar("SELECT starts_at FROM rounds WHERE tournament_id = %s AND number = 2", (tid,)) is not None
