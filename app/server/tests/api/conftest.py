"""Фикстуры тестов REST и Socket.IO: приложение на временной схеме, вход пользователей, поддельное время."""

from __future__ import annotations

import random

import pytest
from psycopg.types.json import Jsonb
from werkzeug.security import generate_password_hash

from viruses import create_app
from viruses.extensions import socketio
from viruses.game.mapgen import generate_layout

PASSWORD = "secret123"
# Хэш считается один раз: scrypt медленный, а пользователей в тестах много.
PASSWORD_HASH = generate_password_hash(PASSWORD)


class FakeClock:
    """Время, которое тест двигает вручную."""

    def __init__(self, start: float = 1_000_000.0):
        self.value = start

    def __call__(self) -> float:
        return self.value

    def advance(self, seconds: float) -> None:
        self.value += seconds


@pytest.fixture(scope="session")
def app(_schema_db):
    app = create_app({
        "TESTING": True,
        "DB_SCHEMA": _schema_db.schema,
        "SECRET_KEY": "test",
        "RECONNECT_TIMEOUT": 60,
        "NO_SHOW_TIMEOUT": 300,
        "MAP_CHOICE_TIMEOUT": 30,
        "OFFLINE_GRACE": 0,
    })
    yield app
    app.extensions["db"].close()


@pytest.fixture
def rt(app, db):
    """Объекты реального времени с чистым состоянием (база уже очищена фикстурой db)."""
    from viruses.realtime import init_realtime

    return init_realtime(app)


@pytest.fixture
def clock(rt):
    fake = FakeClock()
    rt.games.now = rt.matchmaker.now = rt.tournaments.now = rt.challenges.now = fake
    return fake


@pytest.fixture
def make_user(db):
    def make(username: str, rating: int = 1500, role: str = "player") -> dict:
        return db.fetch_one(
            "INSERT INTO users (username, email, password_hash, role, rating)"
            " VALUES (%s, %s, %s, %s, %s) RETURNING id, username, rating",
            (username, f"{username}@example.com", PASSWORD_HASH, role, rating))
    return make


@pytest.fixture
def login(app):
    """HTTP-клиент, вошедший под пользователем."""
    def make(username: str):
        client = app.test_client()
        res = client.post("/api/auth/login", json={"login": username, "password": PASSWORD})
        assert res.status_code == 200, res.json
        return client
    return make


@pytest.fixture
def sock(app, login, rt):
    """Socket.IO-клиент пользователя (с cookie его HTTP-сессии)."""
    clients = []

    def make(username: str):
        client = socketio.test_client(app, flask_test_client=login(username))
        assert client.is_connected()
        clients.append(client)
        return client

    yield make
    for client in clients:
        if client.is_connected():
            client.disconnect()


@pytest.fixture
def pool_map(db):
    """Карта пула 10×10 (без случайности: фиксированное зерно)."""
    def make(name: str = "Тестовая", size: int = 10, seed: int = 1) -> int:
        layout = generate_layout(size, rng=random.Random(seed))
        return db.scalar("INSERT INTO maps (size, name, layout, kind) VALUES (%s, %s, %s, 'pool') RETURNING id",
                         (size, name, Jsonb(layout)))
    return make


def events(client, name: str) -> list:
    """Полученные клиентом события с данным именем (очередь событий клиента очищается)."""
    return [e["args"][0] for e in client.get_received() if e["name"] == name]


def received(client) -> dict[str, list]:
    out: dict[str, list] = {}
    for e in client.get_received():
        out.setdefault(e["name"], []).append(e["args"][0] if e["args"] else None)
    return out
