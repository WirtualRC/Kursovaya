"""Турниры через REST и турнирные партии через Socket.IO: запуск, явка, выбор карты, неявка."""

from datetime import datetime, timedelta, timezone

import pytest

from .conftest import events, received


def future(hours: float = 1) -> str:
    return (datetime.now(timezone.utc) + timedelta(hours=hours)).isoformat()


@pytest.fixture
def setup(make_user, login, pool_map):
    """Организатор, четыре игрока и две карты пула."""
    make_user("organizer")
    players = [make_user(f"player{i}") for i in range(1, 5)]
    maps = [pool_map("Первая", seed=1), pool_map("Вторая", seed=2)]
    return login("organizer"), players, maps


def create(client, maps, **extra):
    body = {"name": "Кубок", "description": "", "starts_at": future(), "min_players": 4, "max_players": 8,
            "map_ids": maps, "random_map_size": None, **extra}
    res = client.post("/api/tournaments", json=body)
    assert res.status_code == 201, res.json
    return res.json["id"]


def test_create_validation(setup):
    org, _, maps = setup
    bad = [
        {"name": ""}, {"starts_at": "2000-01-01T00:00:00Z"}, {"min_players": 3},
        {"min_players": 8, "max_players": 6}, {"map_ids": []}, {"random_map_size": 21},
    ]
    for patch in bad:
        body = {"name": "Кубок", "starts_at": future(), "min_players": 4, "max_players": 8, "map_ids": maps, **patch}
        assert org.post("/api/tournaments", json=body).status_code == 400, patch


def test_register_edit_and_cancel_permissions(setup, login):
    org, players, maps = setup
    tid = create(org, maps)
    p1 = login("player1")
    assert p1.post(f"/api/tournaments/{tid}/register").status_code == 200
    assert p1.post(f"/api/tournaments/{tid}/register").status_code == 409
    details = p1.get(f"/api/tournaments/{tid}").json
    assert details["is_registered"] and not details["can_edit"] and not details["can_cancel"]
    assert [p["username"] for p in details["participants"]] == ["player1"]

    body = {"name": "Кубок-2", "starts_at": future(2), "min_players": 4, "max_players": 6, "map_ids": maps[:1]}
    assert p1.patch(f"/api/tournaments/{tid}", json=body).status_code == 403
    assert org.patch(f"/api/tournaments/{tid}", json=body).status_code == 200
    details = org.get(f"/api/tournaments/{tid}").json
    assert details["name"] == "Кубок-2" and len(details["maps"]) == 1 and details["can_edit"]

    assert p1.post(f"/api/tournaments/{tid}/unregister").status_code == 200
    assert p1.post(f"/api/tournaments/{tid}/cancel").status_code == 403
    assert org.post(f"/api/tournaments/{tid}/cancel").status_code == 200
    assert org.get(f"/api/tournaments?status=cancelled").json[0]["id"] == tid


def test_admin_cancels_running_tournament(setup, login, make_user, db, rt):
    org, players, maps = setup
    tid = create(org, maps)
    for p in players:
        db.execute("SELECT register_participant(%s, %s)", (tid, p["id"]))
    db.execute("SELECT start_tournament(%s)", (tid,))
    assert org.post(f"/api/tournaments/{tid}/cancel").status_code == 403
    make_user("boss", role="admin")
    assert login("boss").post(f"/api/tournaments/{tid}/cancel").status_code == 200


def start_now(db, tid):
    db.execute("UPDATE tournaments SET starts_at = now() - interval '1 second' WHERE id = %s", (tid,))


def test_full_tournament_game_flow(setup, rt, clock, db, sock):
    org, players, maps = setup
    tid = create(org, maps)
    for p in players:
        db.execute("SELECT register_participant(%s, %s)", (tid, p["id"]))
    clients = {p["id"]: sock(p["username"]) for p in players}

    start_now(db, tid)
    rt.tournaments.tick()  # турнир начался, участники получили уведомление о первом туре
    assert db.scalar("SELECT status FROM tournaments WHERE id = %s", (tid,)) == "in_progress"
    note = events(clients[players[0]["id"]], "tournament:round_started")[0]
    assert note["round"] == 1 and note["game_id"]

    game = db.fetch_one("SELECT g.* FROM games g JOIN rounds r ON r.id = g.round_id"
                        " WHERE r.tournament_id = %s AND r.number = 1 ORDER BY g.id LIMIT 1", (tid,))
    blue, red = clients[game["blue_id"]], clients[game["red_id"]]

    # Явился один — ждём второго.
    blue.emit("game:join", {"id": game["id"]}, callback=True)
    state = received(blue)["game:state"][0]
    assert state["status"] == "scheduled" and state["you"] == "blue" and state["no_show_deadline"]
    # Явился второй — выбор карты.
    red.emit("game:join", {"id": game["id"]}, callback=True)
    choice = received(blue)["mapchoice:state"][-1]
    assert len(choice["maps"]) == 2 and choice["random_map_size"] is None
    assert db.scalar("SELECT status FROM games WHERE id = %s", (game["id"],)) == "map_choice"

    assert blue.emit("mapchoice:pick", {"id": game["id"], "map_id": None}, callback=True)["error"]
    assert blue.emit("mapchoice:pick", {"id": game["id"], "map_id": maps[1]}, callback=True) == {"ok": True}
    assert received(red)["mapchoice:state"][-1]["picked"] == {"blue": True, "red": False}
    # Красный не выбрал за 30 с — принимает выбор синего.
    clock.advance(31)
    rt.tournaments.tick()
    state = received(red)["game:state"][-1]
    assert state["status"] == "in_progress" and state["map"]["id"] == maps[1] and state["you"] == "red"
    assert rt.games.get(game["id"]) is not None

    # Сдача — очко сопернику.
    red.emit("game:resign", {"id": game["id"]}, callback=True)
    points = db.scalar("SELECT points FROM participations WHERE tournament_id = %s AND user_id = %s",
                       (tid, game["blue_id"]))
    assert float(points) == 1


def test_no_show_after_timeout(setup, rt, db, sock, app):
    org, players, maps = setup
    tid = create(org, maps)
    for p in players:
        db.execute("SELECT register_participant(%s, %s)", (tid, p["id"]))
    start_now(db, tid)
    rt.tournaments.tick()
    game = db.fetch_one("SELECT g.* FROM games g JOIN rounds r ON r.id = g.round_id"
                        " WHERE r.tournament_id = %s ORDER BY g.id LIMIT 1", (tid,))
    username = db.scalar("SELECT username FROM users WHERE id = %s", (game["blue_id"],))
    sock(username).emit("game:join", {"id": game["id"]}, callback=True)

    # Время тура истекло (5 минут).
    db.execute("UPDATE rounds SET starts_at = starts_at - interval '6 minutes' WHERE tournament_id = %s", (tid,))
    rt.tournaments.tick()
    games = db.fetch_all("SELECT g.* FROM games g JOIN rounds r ON r.id = g.round_id"
                         " WHERE r.tournament_id = %s AND r.number = 1 ORDER BY g.id", (tid,))
    first, second = games
    assert (first["status"], first["result"], first["end_reason"]) == ("not_played", "blue", "no_show")
    assert (second["status"], second["result"]) == ("not_played", "draw")
    # Тур закрыт — начался второй.
    assert db.scalar("SELECT starts_at FROM rounds WHERE tournament_id = %s AND number = 2", (tid,)) is not None


def test_not_enough_players_cancels_at_start(setup, rt, db):
    org, players, maps = setup
    tid = create(org, maps)
    db.execute("SELECT register_participant(%s, %s)", (tid, players[0]["id"]))
    start_now(db, tid)
    rt.tournaments.tick()
    assert db.scalar("SELECT status FROM tournaments WHERE id = %s", (tid,)) == "cancelled"
