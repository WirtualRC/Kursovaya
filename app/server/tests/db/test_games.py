"""Партии: создание, переходы статусов, запись, завершение и рейтинг Эло."""

import psycopg
import pytest

from viruses.errors import Conflict

from .helpers import make_map, make_user


@pytest.fixture
def players(db):
    return make_user(db, "alice"), make_user(db, "bob")


@pytest.fixture
def game(db, players):
    map_id = make_map(db, size=14)
    return db.scalar("SELECT create_game(%s, %s, %s)", (*players, map_id))


def test_create_game_sets_time_control_by_map_size(db, game):
    row = db.fetch_one("SELECT * FROM games WHERE id = %s", (game,))
    assert row["status"] == "in_progress"
    assert row["initial_time"] == 240
    assert float(row["increment"]) == 0.5
    assert row["started_at"] is not None


def test_create_game_rejects_disabled_pool_map(db, players):
    map_id = make_map(db)
    db.execute("UPDATE maps SET active = false WHERE id = %s", (map_id,))
    with pytest.raises(Conflict, match="Карта недоступна"):
        db.scalar("SELECT create_game(%s, %s, %s)", (*players, map_id))


def test_players_must_differ(db, players):
    map_id = make_map(db)
    with pytest.raises(psycopg.errors.CheckViolation):
        db.scalar("SELECT create_game(%s, %s, %s)", (players[0], players[0], map_id))


def test_record_can_only_be_appended(db, game):
    db.execute("UPDATE games SET record = 'A2/120.0' WHERE id = %s", (game,))
    db.execute("UPDATE games SET record = record || ' B2/119.5' WHERE id = %s", (game,))
    with pytest.raises(Conflict, match="только дополнять"):
        db.execute("UPDATE games SET record = 'C3/100.0' WHERE id = %s", (game,))


def test_status_transition_is_checked(db, game):
    with pytest.raises(Conflict, match="Недопустимый переход"):
        db.execute("UPDATE games SET status = 'map_choice', map_id = NULL, initial_time = NULL,"
                   " increment = NULL, started_at = NULL WHERE id = %s", (game,))


def test_finish_equal_ratings_win(db, game, players):
    changes = db.fetch_all("SELECT * FROM finish_game(%s, 'blue', 'position')", (game,))
    assert {(c["player_id"], c["old_rating"], c["new_rating"]) for c in changes} == {
        (players[0], 1500, 1520), (players[1], 1500, 1480)}
    ratings = db.fetch_all("SELECT id, rating FROM users ORDER BY id")
    assert [r["rating"] for r in ratings] == [1520, 1480]
    row = db.fetch_one("SELECT status, result, end_reason, finished_at FROM games WHERE id = %s", (game,))
    assert (row["status"], row["result"], row["end_reason"]) == ("finished", "blue", "position")
    assert row["finished_at"] is not None


def test_finish_draw_moves_ratings_toward_each_other(db, players):
    db.execute("UPDATE users SET rating = 1700 WHERE id = %s", (players[0],))
    game = db.scalar("SELECT create_game(%s, %s, %s)", (*players, make_map(db)))
    db.fetch_all("SELECT * FROM finish_game(%s, 'draw', 'agreement')", (game,))
    # E = 1 / (1 + 10^(−200/400)) ≈ 0,76; 40 · (0,5 − 0,76) ≈ −10.
    assert db.scalar("SELECT rating FROM users WHERE id = %s", (players[0],)) == 1690
    assert db.scalar("SELECT rating FROM users WHERE id = %s", (players[1],)) == 1510


def test_k_factor_drops_to_20_after_30_games(db, players):
    map_id = make_map(db)
    for _ in range(30):
        game = db.scalar("SELECT create_game(%s, %s, %s)", (*players, map_id))
        db.fetch_all("SELECT * FROM finish_game(%s, 'draw', 'agreement')", (game,))
    db.execute("UPDATE users SET rating = 1500")
    game = db.scalar("SELECT create_game(%s, %s, %s)", (*players, map_id))
    changes = db.fetch_all("SELECT * FROM finish_game(%s, 'red', 'resign')", (game,))
    assert {c["new_rating"] for c in changes} == {1490, 1510}


def test_finished_game_cannot_be_finished_again(db, game):
    db.fetch_all("SELECT * FROM finish_game(%s, 'red', 'timeout')", (game,))
    with pytest.raises(Conflict, match="не идёт"):
        db.fetch_all("SELECT * FROM finish_game(%s, 'blue', 'timeout')", (game,))


def test_finished_game_is_immutable(db, game):
    db.fetch_all("SELECT * FROM finish_game(%s, 'red', 'timeout')", (game,))
    with pytest.raises(Conflict, match="не изменяется"):
        db.execute("UPDATE games SET record = record || 'x' WHERE id = %s", (game,))


def test_rating_change_needs_a_pair(db, game, players):
    db.fetch_all("SELECT * FROM finish_game(%s, 'blue', 'position')", (game,))
    other = db.scalar("SELECT create_game(%s, %s, %s)", (*players, make_map(db, name="Другая")))
    with pytest.raises(Conflict, match="две записи"):
        db.execute("INSERT INTO rating_changes VALUES (%s, %s, 1500, 1510)", (other, players[0]))


def test_rating_change_only_for_finished_game(db, game, players):
    with pytest.raises(Conflict, match="только у завершённой"):
        db.execute("INSERT INTO rating_changes VALUES (%s, %s, 1500, 1510), (%s, %s, 1500, 1490)",
                   (game, players[0], game, players[1]))


def test_check_constraints_on_domains(db):
    with pytest.raises(psycopg.errors.CheckViolation):
        make_user(db, "x")  # имя короче 3 символов
    with pytest.raises(psycopg.errors.CheckViolation):
        make_map(db, size=21)
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute("INSERT INTO maps (size, name, layout, kind) VALUES (10, NULL, '{}', 'pool')")


def test_username_unique_case_insensitive(db):
    make_user(db, "Petri")
    with pytest.raises(psycopg.errors.UniqueViolation):
        make_user(db, "petri")
