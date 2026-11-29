"""Доработки: таблицы администратора и аннулирование, собственные карты, вызовы, гости, главная страница."""

from datetime import datetime, timedelta, timezone

import pytest

from viruses.extensions import socketio

from .conftest import events, received


def finish(db, blue, red, map_id, result="blue", record="B1/120.0"):
    game = db.scalar("SELECT create_game(%s, %s, %s)", (blue, red, map_id))
    db.execute("UPDATE games SET record = %s WHERE id = %s", (record, game))
    db.fetch_all("SELECT * FROM finish_game(%s, %s, 'position')", (game, result))
    return game


# ---------------------------------------------------------------- администрирование

@pytest.fixture
def admin(make_user, login):
    make_user("boss", role="admin")
    return login("boss")


def test_admin_games_filter_sort_and_annul(admin, make_user, pool_map, db):
    alice, bob, carol = make_user("alice"), make_user("bob"), make_user("carol")
    small, big = pool_map("Малая"), pool_map("Большая", size=12, seed=4)
    first = finish(db, alice["id"], bob["id"], small, record="B1/119.0 C1/118.0")
    finish(db, bob["id"], carol["id"], big, "red")

    page = admin.get("/api/admin/games?sort=actions&order=desc").json
    assert page["total"] == 2 and page["items"][0]["id"] == first and page["items"][0]["actions"] == 2
    assert admin.get("/api/admin/games?q=CAR").json["total"] == 1
    assert admin.get("/api/admin/games?size=12").json["items"][0]["map"]["name"] == "Большая"
    assert admin.get("/api/admin/games?sort=hack;drop").status_code == 400

    assert admin.post(f"/api/admin/games/{first}/annul", json={"reason": ""}).status_code == 409
    assert admin.post(f"/api/admin/games/{first}/annul", json={"reason": "Подстроенная партия"}).status_code == 200
    annulled = admin.get("/api/admin/games?status=annulled").json["items"]
    assert [g["id"] for g in annulled] == [first] and annulled[0]["annul_reason"] == "Подстроенная партия"
    # Рейтинг пересчитан: у alice снова 1500, партия видна в истории как аннулированная.
    assert db.scalar("SELECT rating FROM users WHERE id = %s", (alice["id"],)) == 1500
    history = admin.get("/api/users/alice/games").json["items"]
    assert history[0]["annulled"] is True
    assert admin.get("/api/users/alice").json["stats"]["games"] == 0

    log = admin.get("/api/admin/rating-changes?annulled=true").json
    assert log["total"] == 2 and all(r["delta"] == 0 for r in log["items"])


def test_admin_users_sorting_and_roles(admin, make_user, db):
    make_user("zed", rating=1700), make_user("amy", rating=1300)
    names = [u["username"] for u in admin.get("/api/admin/users?sort=rating&order=desc&role=player").json["items"]]
    assert names == ["zed", "amy"]
    amy = db.scalar("SELECT id FROM users WHERE username = 'amy'")
    assert admin.post(f"/api/admin/users/{amy}/role", json={"role": "admin"}).status_code == 200
    assert admin.get("/api/admin/users?role=admin&sort=username&order=asc").json["total"] == 2
    me = db.scalar("SELECT id FROM users WHERE username = 'boss'")
    assert admin.post(f"/api/admin/users/{me}/role", json={"role": "player"}).status_code == 400


def test_admin_maps_tournaments_and_stats(admin, make_user, login, pool_map):
    pool_map("Пул")
    make_user("author")
    author = login("author")
    layout = author.post("/api/maps/generate", json={"size": 11}).json["layout"]
    author.post("/api/maps/custom", json={"name": "Авторская", "layout": layout})

    custom = admin.get("/api/admin/maps?kind=custom").json["items"]
    assert [m["name"] for m in custom] == ["Авторская"] and custom[0]["author"]["username"] == "author"
    assert admin.get("/api/admin/maps?kind=pool&size=11").json["total"] == 0
    assert admin.get("/api/admin/tournaments?status=registration").json["total"] == 0
    stats = admin.get("/api/admin/stats").json
    assert stats["custom_maps"] == 1 and len(stats["games_by_day"]) == 30


# ---------------------------------------------------------------- собственные карты

def test_custom_maps_in_tournament(make_user, login, pool_map):
    make_user("organizer"), make_user("stranger")
    org, other = login("organizer"), login("stranger")
    assert org.post("/api/maps/generate", json={"size": 21}).status_code == 400
    layout = org.post("/api/maps/generate", json={"size": 10, "removal": 0.8}).json["layout"]
    assert layout["size"] == 10

    mine = org.post("/api/maps/custom", json={"name": "Моя", "layout": layout}).json
    assert mine["kind"] == "custom"
    assert org.post("/api/maps/custom", json={"name": "моя", "layout": layout}).status_code == 409
    assert [m["name"] for m in org.get("/api/maps/mine").json] == ["Моя"]
    assert other.get("/api/maps/mine").json == []
    # Собственные карты не попадают в пул.
    assert org.get("/api/maps").json == []

    body = {"name": "Кубок", "starts_at": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat(),
            "min_players": 4, "max_players": 8, "map_ids": [mine["id"], pool_map()]}
    tid = org.post("/api/tournaments", json=body).json["id"]
    kinds = sorted(m["kind"] for m in org.get(f"/api/tournaments/{tid}").json["maps"])
    assert kinds == ["custom", "pool"]
    # Чужую собственную карту в свой турнир добавить нельзя.
    assert other.post("/api/tournaments", json=body).status_code == 409


# ---------------------------------------------------------------- вызовы

@pytest.fixture
def duel(make_user, sock, rt, clock):
    make_user("alice", rating=1500), make_user("bob", rating=1600)
    return sock("alice"), sock("bob")


def test_challenge_accept_creates_rated_game(duel, pool_map, db, rt):
    alice, bob = duel
    map_id = pool_map()
    ack = alice.emit("challenge:send", {"username": "BOB", "map_id": map_id}, callback=True)
    assert ack["ok"] and ack["challenge"]["to"]["username"] == "bob"
    incoming = events(bob, "challenge:incoming")[0]
    assert incoming["from"]["username"] == "alice" and incoming["map"]["id"] == map_id
    assert bob.emit("challenge:list", {}, callback=True)["incoming"][0]["id"] == incoming["id"]

    ack = bob.emit("challenge:accept", {"id": incoming["id"]}, callback=True)
    game_id = ack["game_id"]
    assert events(alice, "match:found")[-1]["game_id"] == game_id
    row = db.fetch_one("SELECT status, map_id, round_id FROM games WHERE id = %s", (game_id,))
    assert row == {"status": "in_progress", "map_id": map_id, "round_id": None}
    assert rt.challenges.pending(1) == {"incoming": [], "outgoing": []}


def test_challenge_decline_cancel_and_expiry(duel, rt, clock):
    alice, bob = duel
    c = alice.emit("challenge:send", {"username": "bob", "random_size": 12}, callback=True)["challenge"]
    assert c["random_size"] == 12
    assert alice.emit("challenge:send", {"username": "bob", "random_size": 12}, callback=True)["error"]
    assert bob.emit("challenge:send", {"username": "alice", "random_size": 10}, callback=True)["error"]
    bob.emit("challenge:decline", {"id": c["id"]}, callback=True)
    assert events(alice, "challenge:closed")[-1] == {"id": c["id"], "reason": "declined", "game_id": None}

    c = alice.emit("challenge:send", {"username": "bob", "random_size": 12}, callback=True)["challenge"]
    assert alice.emit("challenge:cancel", {"id": c["id"]}, callback=True) == {"ok": True}
    assert bob.emit("challenge:accept", {"id": c["id"]}, callback=True)["error"] == "Вызов уже не действует"

    c = alice.emit("challenge:send", {"username": "bob", "random_size": 12}, callback=True)["challenge"]
    clock.advance(61)
    rt.challenges.tick()
    assert events(bob, "challenge:closed")[-1]["reason"] == "expired"


def test_challenge_rules(duel, make_user, rt):
    alice, bob = duel
    make_user("sleepy")
    assert alice.emit("challenge:send", {"username": "sleepy", "random_size": 10},
                      callback=True)["error"] == "sleepy сейчас не в сети"
    assert alice.emit("challenge:send", {"username": "alice", "random_size": 10},
                      callback=True)["error"] == "Нельзя вызвать самого себя"
    assert alice.emit("challenge:send", {"username": "nobody", "random_size": 10},
                      callback=True)["error"] == "Игрок не найден"
    # Вызванный ушёл с сайта — вызов отменяется.
    c = alice.emit("challenge:send", {"username": "bob", "random_size": 10}, callback=True)["challenge"]
    bob.disconnect()
    assert events(alice, "challenge:closed")[-1] == {"id": c["id"], "reason": "offline", "game_id": None}


def test_user_search_marks_online(duel, make_user, login):
    make_user("bobcat")
    found = login("alice").get("/api/users/search?q=bob").json
    assert [(u["username"], u["online"]) for u in found] == [("bob", True), ("bobcat", False)]


# ---------------------------------------------------------------- гости и главная страница

def test_guest_watches_live_game(rt, clock, make_user, pool_map, sock, app):
    alice, bob = make_user("alice"), make_user("bob")
    live = rt.games.create_game(alice["id"], bob["id"], pool_map())
    blue = sock("alice")
    blue.emit("game:join", {"id": live.id}, callback=True)

    guest = socketio.test_client(app, flask_test_client=app.test_client())
    assert guest.emit("game:join", {"id": live.id}, callback=True) == {"ok": True}
    assert received(guest)["game:state"][0]["you"] is None
    assert guest.emit("game:act", {"id": live.id, "cell": [0, 1]}, callback=True)["error"] == "Войдите в систему"
    cell = list(sorted(live.game.legal_cells())[0])
    blue.emit("game:act", {"id": live.id, "cell": cell}, callback=True)
    assert events(guest, "game:update")[0]["action"]["cell"] == cell
    guest.disconnect()


def test_home_page_data(app, make_user, pool_map, db, rt):
    alice, bob = make_user("alice"), make_user("bob")
    finish(db, alice["id"], bob["id"], pool_map())
    home = app.test_client().get("/api/home").json
    assert home["stats"]["players"] == 2 and home["stats"]["games_finished"] == 1
    assert [p["username"] for p in home["top"]] == ["alice", "bob"]


def test_active_game_is_pushed(rt, clock, make_user, pool_map, sock):
    make_user("alice"), make_user("bob")
    alice = sock("alice")
    live = rt.games.create_game(1, 2, pool_map())
    assert events(alice, "user:active_game")[-1] == {"game_id": live.id}
    rt.games.resign(1, live.id)
    assert events(alice, "user:active_game")[-1] == {"game_id": None}


def test_reload_keeps_challenges_and_queue(duel, rt, sock):
    """Перезагрузка страницы (сокет закрылся и сразу открылся) не отменяет вызовы."""
    import time

    alice, bob = duel
    rt.offline_grace = 0.3
    c = alice.emit("challenge:send", {"username": "bob", "random_size": 10}, callback=True)["challenge"]
    bob.disconnect()
    sock("bob")  # вернулся сразу
    time.sleep(0.5)
    assert rt.challenges.pending(2)["incoming"][0]["id"] == c["id"]

    alice.disconnect()  # ушла совсем — после паузы вызов отменяется
    time.sleep(0.5)
    assert rt.challenges.pending(2) == {"incoming": [], "outgoing": []}
