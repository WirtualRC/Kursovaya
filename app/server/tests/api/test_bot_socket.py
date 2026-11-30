"""Игра против бота через Socket.IO: события bot:* и отсутствие запросов к базе во время партии."""

import time

import pytest

from viruses.bot import engine as eng
from viruses.bot import manager as mgr

pytestmark = pytest.mark.skipif(not eng.available(), reason="движок crossfish не установлен")


class Inbox:
    """Все события, полученные клиентом (бот ходит в фоновом потоке, поэтому их ждём)."""

    def __init__(self, client):
        self.client = client
        self.items: list[tuple[str, dict]] = []

    def pull(self):
        self.items += [(e["name"], e["args"][0]) for e in self.client.get_received()]

    def all(self, name):
        self.pull()
        return [d for n, d in self.items if n == name]

    def wait(self, name, pred=lambda d: True, timeout=10.0):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            found = [d for d in self.all(name) if pred(d)]
            if found:
                return found[-1]
            time.sleep(0.05)
        raise AssertionError(f"не дождались {name}")


@pytest.fixture
def forbid_db(app, monkeypatch):
    """Вызов включает запрет: любое обращение к базе — ошибка теста."""
    db = app.extensions["db"]

    def forbid():
        def fail(*_a, **_k):
            raise AssertionError("партия с ботом обратилась к базе данных")
        for name in ("fetch_all", "fetch_one", "scalar", "execute", "transaction"):
            monkeypatch.setattr(db, name, fail)
    return forbid


def test_bot_game_without_database(make_user, sock, forbid_db, monkeypatch):
    monkeypatch.setattr(mgr, "MIN_ACTION_SECONDS", 0)
    make_user("alice")
    client = sock("alice")  # вход и подключение сокета — до запрета: это обычная работа сайта
    inbox = Inbox(client)
    inbox.pull()
    forbid_db()

    status = client.emit("bot:status", {}, callback=True)
    assert status["ok"] and status["available"] and status["active_game"] is None

    res = client.emit("bot:new", {"size": 10, "level": "easy", "color": "blue", "eval": "hce"}, callback=True)
    assert res["ok"], res
    gid = res["id"]
    assert client.emit("bot:join", {"id": gid}, callback=True) == {"ok": True}
    state = inbox.wait("bot:state")
    assert state["you"] == "blue" and state["red"]["username"] == mgr.BOT_NAME and state["red"]["bot"]

    # Серия человека из трёх действий, затем ответ бота.
    for n in range(1, 4):
        cell = inbox.all("bot:legal")[-1]["cells"][0]
        assert client.emit("bot:act", {"id": gid, "cell": cell}, callback=True) == {"ok": True}
        inbox.wait("bot:update", lambda d, n=n: d["action"]["n"] == n)
    last = inbox.wait("bot:update", lambda d: d["action"]["n"] == 6)
    assert last["turn"] == "blue" and last["bot"]["thinking"] is False
    assert [d["action"]["color"] for d in inbox.all("bot:update")][3:6] == ["red"] * 3

    assert client.emit("bot:resign", {"id": gid}, callback=True) == {"ok": True}
    over = inbox.wait("bot:over")
    assert over["result"] == {"winner": "red", "reason": "resign"}


def test_foreign_bot_game_is_hidden(make_user, sock):
    make_user("alice"), make_user("bob")
    alice, bob = sock("alice"), sock("bob")
    gid = alice.emit("bot:new", {"size": 10, "level": "easy", "color": "red", "eval": "hce"}, callback=True)["id"]
    assert "error" in bob.emit("bot:join", {"id": gid}, callback=True)
    assert "error" in bob.emit("bot:act", {"id": gid, "cell": [0, 1]}, callback=True)
    alice.emit("bot:resign", {"id": gid}, callback=True)
