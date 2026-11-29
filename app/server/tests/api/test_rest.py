"""Профили, рейтинг, просмотр партий, карты, администрирование."""

import json
import random

from viruses.game.mapgen import generate_layout


def finish(db, blue, red, map_id, result="blue", record="B1/120.0"):
    game = db.scalar("SELECT create_game(%s, %s, %s)", (blue, red, map_id))
    db.execute("UPDATE games SET record = %s WHERE id = %s", (record, game))
    db.fetch_all("SELECT * FROM finish_game(%s, %s, 'position')", (game, result))
    return game


def test_profile_rating_and_history(make_user, login, pool_map, db):
    alice, bob = make_user("alice"), make_user("bob")
    make_user("boss", role="admin")
    map_id = pool_map()
    finish(db, alice["id"], bob["id"], map_id, "blue")
    finish(db, bob["id"], alice["id"], map_id, "draw")
    client = login("bob")

    rating = client.get("/api/rating").json
    assert [r["username"] for r in rating["items"]] == ["alice", "bob"]  # администратора нет
    assert rating["items"][0]["place"] == 1 and rating["items"][0]["games"] == 2

    profile = client.get("/api/users/alice").json
    assert profile["stats"] == {"games": 2, "wins": 1, "losses": 0, "draws": 1}
    assert [p["rating"] for p in profile["rating_history"]][0] == 1500
    assert len(profile["rating_history"]) == 3
    assert "email" not in profile
    assert client.get("/api/users/bob").json["email"] == "bob@example.com"

    games = client.get("/api/users/alice/games").json
    assert games["total"] == 2
    latest = games["items"][0]
    assert latest["outcome"] == "draw" and latest["color"] == "red" and latest["opponent"]["username"] == "bob"
    assert client.get("/api/users/nobody").status_code == 404


def test_game_view_for_replay(make_user, login, pool_map, db):
    alice, bob = make_user("alice"), make_user("bob")
    game = finish(db, alice["id"], bob["id"], pool_map(), record="B1/119.0 xA2/118.5")
    view = login("alice").get(f"/api/games/{game}").json
    assert view["actions"] == [
        {"n": 1, "series": 1, "color": "blue", "cell": [0, 1], "kind": "place", "clock": 119.0},
        {"n": 2, "series": 1, "color": "blue", "cell": [1, 0], "kind": "capture", "clock": 118.5},
    ]
    assert view["result"] == {"winner": "blue", "reason": "position"}
    assert view["rating_changes"]["blue"] == {"before": 1500, "after": 1520}
    assert view["map"]["layout"]["size"] == 10


def test_maps_and_sizes(make_user, login, pool_map, db):
    make_user("alice")
    first = pool_map("Первая")
    pool_map("Отключённая", seed=3)
    db.execute("UPDATE maps SET active = false WHERE name = 'Отключённая'")
    client = login("alice")
    maps = client.get("/api/maps").json
    assert [m["id"] for m in maps] == [first]
    assert maps[0]["initial_time"] == 120
    sizes = client.get("/api/maps/sizes").json
    assert [s["size"] for s in sizes] == [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 25]


def test_admin_maps_and_users(make_user, login, db):
    make_user("boss", role="admin")
    target = make_user("victim")
    admin = login("boss")

    layout = generate_layout(12, rng=random.Random(5))
    res = admin.post("/api/admin/maps", json={"name": "Новая", "layout": layout})
    assert res.status_code == 201 and res.json["size"] == 12
    assert admin.post("/api/admin/maps", json={"name": "Новая", "layout": layout}).status_code == 409
    broken = json.loads(json.dumps(layout))
    broken["walls"][0][0] = 0  # граница открыта
    res = admin.post("/api/admin/maps", json={"name": "Сломанная", "layout": broken})
    assert res.status_code == 400 and "Схема поля" in res.json["error"]

    map_id = admin.get("/api/admin/maps").json["items"][0]["id"]
    assert admin.post(f"/api/admin/maps/{map_id}/disable").status_code == 200
    assert admin.get("/api/admin/maps").json["items"][0]["active"] is False

    assert admin.post(f"/api/admin/users/{target['id']}/block").status_code == 200
    users = {u["username"]: u for u in admin.get("/api/admin/users?q=vic").json["items"]}
    assert users["victim"]["blocked"] is True
    me = db.scalar("SELECT id FROM users WHERE username = 'boss'")
    assert admin.post(f"/api/admin/users/{me}/block").status_code == 400

    stats = admin.get("/api/admin/stats").json
    assert stats["users"] == 2 and stats["blocked_users"] == 1 and stats["pool_maps"] == 0
