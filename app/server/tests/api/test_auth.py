"""Регистрация, вход и разграничение прав."""

from .conftest import PASSWORD


def test_register_logs_in(app, db):
    client = app.test_client()
    res = client.post("/api/auth/register", json={"username": "Новичок", "email": "New@Example.com",
                                                  "password": "qwerty1"})
    assert res.status_code == 200
    assert res.json["username"] == "Новичок"
    assert res.json["email"] == "new@example.com"
    assert res.json["rating"] == 1500
    assert client.get("/api/auth/me").json["user"]["username"] == "Новичок"
    # Хранится только хэш пароля.
    assert db.scalar("SELECT password_hash FROM users") != "qwerty1"


def test_register_validation(app, make_user):
    make_user("taken")
    client = app.test_client()
    cases = [
        ({"username": "ab", "email": "a@b.ru", "password": "qwerty1"}, 400),
        ({"username": "ok_name", "email": "nope", "password": "qwerty1"}, 400),
        ({"username": "ok_name", "email": "a@b.ru", "password": "123"}, 400),
        ({"username": "TAKEN", "email": "a@b.ru", "password": "qwerty1"}, 409),
        ({"username": "other", "email": "taken@example.com", "password": "qwerty1"}, 409),
    ]
    for body, status in cases:
        res = client.post("/api/auth/register", json=body)
        assert res.status_code == status, body
        assert res.json["error"]


def test_login_by_name_or_email_and_logout(app, make_user):
    make_user("alice")
    client = app.test_client()
    assert client.post("/api/auth/login", json={"login": "alice", "password": "bad"}).status_code == 400
    assert client.post("/api/auth/login", json={"login": "ALICE@example.com", "password": PASSWORD}).status_code == 200
    client.post("/api/auth/logout")
    assert client.get("/api/auth/me").json["user"] is None


def test_guest_can_read_but_not_act(app):
    client = app.test_client()
    for path in ("/api/rating", "/api/maps", "/api/tournaments", "/api/games/live", "/api/home"):
        assert client.get(path).status_code == 200, path
    for path in ("/api/maps/mine", "/api/users/search?q=a"):
        assert client.get(path).status_code == 401, path
    assert client.post("/api/tournaments", json={}).status_code == 401
    assert client.post("/api/maps/generate", json={"size": 10}).status_code == 401


def test_blocked_user_cannot_login_and_session_ends(app, make_user, login, db):
    user = make_user("bad_guy")
    client = login("bad_guy")
    db.execute("UPDATE users SET blocked = true WHERE id = %s", (user["id"],))
    assert client.get("/api/maps/mine").status_code == 401
    res = app.test_client().post("/api/auth/login", json={"login": "bad_guy", "password": PASSWORD})
    assert res.status_code == 403


def test_admin_only_endpoints(make_user, login):
    make_user("player")
    make_user("boss", role="admin")
    player, admin = login("player"), login("boss")
    for path in ("/api/admin/users", "/api/admin/maps", "/api/admin/stats", "/api/admin/tournaments"):
        assert player.get(path).status_code == 403
        assert admin.get(path).status_code == 200


def test_update_account(make_user, login):
    make_user("alice")
    client = login("alice")
    res = client.patch("/api/auth/me", json={"current_password": "wrong", "email": "x@y.ru"})
    assert res.status_code == 400
    res = client.patch("/api/auth/me", json={"current_password": PASSWORD, "email": "new@mail.ru",
                                             "new_password": "another1"})
    assert res.status_code == 200 and res.json["email"] == "new@mail.ru"
    client.post("/api/auth/logout")
    assert client.post("/api/auth/login", json={"login": "alice", "password": "another1"}).status_code == 200


def test_guest_socket_can_only_watch(app, rt):
    from viruses.extensions import socketio

    client = socketio.test_client(app, flask_test_client=app.test_client())
    assert client.is_connected()
    assert client.emit("queue:join", {"random_size": 10}, callback=True) == {"error": "Войдите в систему"}
    assert client.emit("challenge:list", {}, callback=True) == {"error": "Войдите в систему"}
    client.disconnect()
