"""Общие фикстуры тестов.

Тесты, которым нужна база данных, работают в отдельной временной схеме базы `viruses`
(строка подключения — DATABASE_URL из app/server/.env): схема создаётся один раз на
сеанс pytest по скриптам из sql/, очищается перед каждым тестом и удаляется в конце.
"""

from __future__ import annotations

import os
import uuid
from pathlib import Path

import pytest
from dotenv import load_dotenv

from viruses.db import Database

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

TABLES = "rating_changes, games, rounds, participations, tournament_maps, tournaments, maps, users"


@pytest.fixture(scope="session")
def database_url() -> str:
    url = os.environ.get("DATABASE_URL")
    if not url:
        pytest.skip("DATABASE_URL не задан — тесты с базой данных пропущены")
    return url


@pytest.fixture(scope="session")
def _schema_db(database_url):
    db = Database(database_url, schema=f"test_{uuid.uuid4().hex[:8]}", max_size=12)
    db.recreate_schema()
    yield db
    db.drop_schema()
    db.close()


@pytest.fixture
def db(_schema_db) -> Database:
    """База с пустыми таблицами."""
    _schema_db.execute(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE")
    return _schema_db
