"""Аннулирование партий: полный пересчёт рейтинга, очков и мест; собственные карты в турнирах."""

import psycopg
import pytest

from viruses.errors import Conflict

from .helpers import make_map, make_tournament, make_user, play_round, users


def elo(rating: int, opponent: int, score: float, k: int = 40) -> int:
    expected = 1 / (1 + 10 ** ((opponent - rating) / 400))
    return max(1, rating + round(k * (score - expected)))


def play(db, blue, red, map_id, result):
    game = db.scalar("SELECT create_game(%s, %s, %s)", (blue, red, map_id))
    db.fetch_all("SELECT * FROM finish_game(%s, %s, 'position')", (game, result))
    return game


def rating(db, user):
    return db.scalar("SELECT rating FROM users WHERE id = %s", (user,))


def test_annul_recalculates_later_games(db):
    a, b, c = make_user(db, "aaa"), make_user(db, "bbb"), make_user(db, "ccc")
    map_id = make_map(db)
    first = play(db, a, b, map_id, "blue")   # a 1520, b 1480
    play(db, b, c, map_id, "blue")           # b побеждает c уже с рейтингом 1480
    play(db, a, c, map_id, "red")

    db.execute("SELECT annul_game(%s, 'Договорная партия')", (first,))

    # Как будто первой партии не было: b и c начинают с 1500.
    b1, c1 = elo(1500, 1500, 1), elo(1500, 1500, 0)
    a2, c2 = elo(1500, c1, 0), elo(c1, 1500, 1)
    assert (rating(db, a), rating(db, b), rating(db, c)) == (a2, b1, c2)
    # Записи аннулированной партии сохранены, но рейтинг не меняют.
    rows = db.fetch_all("SELECT rating_before, rating_after FROM rating_changes WHERE game_id = %s", (first,))
    assert all(r["rating_before"] == r["rating_after"] == 1500 for r in rows)
    game = db.fetch_one("SELECT status, annul_reason, result FROM games WHERE id = %s", (first,))
    assert game == {"status": "annulled", "annul_reason": "Договорная партия", "result": "blue"}


def test_annul_requires_reason_and_finished_game(db):
    a, b = make_user(db, "aaa"), make_user(db, "bbb")
    game = db.scalar("SELECT create_game(%s, %s, %s)", (a, b, make_map(db)))
    with pytest.raises(Conflict, match="только завершённую"):
        db.execute("SELECT annul_game(%s, 'x')", (game,))
    db.fetch_all("SELECT * FROM finish_game(%s, 'blue', 'resign')", (game,))
    with pytest.raises(Conflict, match="Укажите причину"):
        db.execute("SELECT annul_game(%s, '  ')", (game,))
    db.execute("SELECT annul_game(%s, 'Ошибка сервера')", (game,))
    with pytest.raises(Conflict, match="только завершённую"):
        db.execute("SELECT annul_game(%s, 'ещё раз')", (game,))
    with pytest.raises(Conflict, match="аннулирована и не изменяется"):
        db.execute("UPDATE games SET annul_reason = 'другая' WHERE id = %s", (game,))


def test_finished_game_can_change_only_to_annulled(db):
    a, b = make_user(db, "aaa"), make_user(db, "bbb")
    game = play(db, a, b, make_map(db), "blue")
    with pytest.raises(Conflict, match="не изменяется"):
        db.execute("UPDATE games SET status = 'annulled', annul_reason = 'x', result = 'red' WHERE id = %s", (game,))
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute("UPDATE games SET status = 'annulled' WHERE id = %s", (game,))


def test_k_factor_ignores_annulled_games(db):
    a, b = make_user(db, "aaa"), make_user(db, "bbb")
    map_id = make_map(db)
    games = [play(db, a, b, map_id, "draw") for _ in range(30)]
    db.execute("SELECT annul_game(%s, 'тест')", (games[0],))
    # 29 рейтинговых партий — K всё ещё 40.
    assert db.scalar("SELECT k_factor(%s)", (a,)) == 40


def test_annul_tournament_game_recalculates_points_and_places(db):
    organizer = make_user(db, "organizer")
    players = users(db, 4)
    map_id = make_map(db)
    tid = make_tournament(db, organizer, players, [map_id])
    db.scalar("SELECT start_tournament(%s)", (tid,))
    for number in (1, 2, 3):
        play_round(db, tid, number, result="blue")
    assert db.scalar("SELECT status FROM tournaments WHERE id = %s", (tid,)) == "finished"

    game = db.fetch_one("SELECT g.* FROM games g JOIN rounds r ON r.id = g.round_id"
                        " WHERE r.tournament_id = %s ORDER BY g.id LIMIT 1", (tid,))
    before = db.scalar("SELECT points FROM participations WHERE tournament_id = %s AND user_id = %s",
                       (tid, game["blue_id"]))
    db.execute("SELECT annul_game(%s, 'Нарушение правил')", (game["id"],))
    after = db.scalar("SELECT points FROM participations WHERE tournament_id = %s AND user_id = %s",
                      (tid, game["blue_id"]))
    assert after == before - 1
    assert db.scalar("SELECT sum(points) FROM participations WHERE tournament_id = %s", (tid,)) == 5
    # Места пересчитаны по новой таблице.
    stored = {r["user_id"]: r["place"] for r in db.fetch_all(
        "SELECT user_id, place FROM participations WHERE tournament_id = %s", (tid,))}
    table = {r["user_id"]: r["place"] for r in db.fetch_all("SELECT * FROM tournament_standings(%s)", (tid,))}
    assert stored == table


def test_annul_no_show(db):
    organizer = make_user(db, "organizer")
    players = users(db, 4)
    tid = make_tournament(db, organizer, players, [make_map(db)])
    db.scalar("SELECT start_tournament(%s)", (tid,))
    game = db.scalar("SELECT g.id FROM games g JOIN rounds r ON r.id = g.round_id"
                     " WHERE r.tournament_id = %s ORDER BY g.id LIMIT 1", (tid,))
    db.execute("SELECT record_no_show(%s, true, false)", (game,))
    db.execute("SELECT annul_game(%s, 'Сбой уведомлений')", (game,))
    assert db.scalar("SELECT sum(points) FROM participations WHERE tournament_id = %s", (tid,)) == 0


# ---------------------------------------------------------------- собственные карты

def make_custom(db, author, name="Своя", size=10):
    return db.scalar("INSERT INTO maps (size, name, layout, kind, author_id) VALUES (%s, %s, '{}', 'custom', %s)"
                     " RETURNING id", (size, name, author))


def test_custom_maps_in_tournament_set(db):
    organizer, other = make_user(db, "organizer"), make_user(db, "other")
    mine, theirs = make_custom(db, organizer), make_custom(db, other)
    tid = make_tournament(db, organizer, [], [mine])
    assert db.scalar("SELECT count(*) FROM tournament_maps WHERE tournament_id = %s", (tid,)) == 1
    with pytest.raises(Conflict, match="собственные карты организатора"):
        db.execute("SELECT set_tournament_maps(%s, %s)", (tid, [theirs]))


def test_custom_map_rules(db):
    author = make_user(db, "author")
    make_custom(db, author, "Лабиринт")
    make_map(db, name="Лабиринт")  # то же название в пуле — можно
    with pytest.raises(psycopg.errors.UniqueViolation):
        make_custom(db, author, "лабиринт")
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute("INSERT INTO maps (size, name, layout, kind) VALUES (10, 'Без автора', '{}', 'custom')")
    # В обычной партии собственные карты не используются.
    a, b = make_user(db, "aaa"), make_user(db, "bbb")
    with pytest.raises(Conflict, match="Карта недоступна"):
        db.scalar("SELECT create_game(%s, %s, %s)", (a, b, make_custom(db, author, "Ещё")))
