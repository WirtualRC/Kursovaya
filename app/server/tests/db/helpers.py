"""Создание тестовых данных напрямую в базе."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

from viruses.db import Database


def make_user(db: Database, name: str, rating: int = 1500, role: str = "player") -> int:
    return db.scalar(
        "INSERT INTO users (username, email, password_hash, role, rating)"
        " VALUES (%s, %s, 'x', %s, %s) RETURNING id",
        (name, f"{name}@example.com", role, rating),
    )


def make_map(db: Database, size: int = 10, name: str | None = "Тест", kind: str = "pool") -> int:
    if kind == "random":
        name = None
    layout = json.dumps({"size": size, "walls": [], "pieces": []})
    return db.scalar(
        "INSERT INTO maps (size, name, layout, kind) VALUES (%s, %s, %s, %s) RETURNING id",
        (size, name, layout, kind),
    )


def make_tournament(db: Database, organizer: int, players: list[int], maps: list[int] = (),
                    min_players: int = 4, max_players: int = 16, random_map_size: int | None = None) -> int:
    tid = db.scalar(
        "INSERT INTO tournaments (organizer_id, name, starts_at, min_players, max_players, random_map_size)"
        " VALUES (%s, 'Турнир', %s, %s, %s, %s) RETURNING id",
        (organizer, datetime.now(timezone.utc) + timedelta(hours=1), min_players, max_players, random_map_size),
    )
    if maps:
        db.execute("SELECT set_tournament_maps(%s, %s)", (tid, list(maps)))
    for user in players:
        db.execute("SELECT register_participant(%s, %s)", (tid, user))
    return tid


def users(db: Database, count: int, prefix: str = "player") -> list[int]:
    return [make_user(db, f"{prefix}{i}") for i in range(1, count + 1)]


def round_games(db: Database, tournament: int, number: int) -> list[dict]:
    return db.fetch_all(
        "SELECT g.* FROM games g JOIN rounds r ON r.id = g.round_id"
        " WHERE r.tournament_id = %s AND r.number = %s ORDER BY g.id",
        (tournament, number),
    )


def play_round(db: Database, tournament: int, number: int, result: str = "blue") -> None:
    """Провести все партии тура: выбор карты, начало, завершение с результатом result."""
    map_id = db.scalar("SELECT map_id FROM tournament_maps WHERE tournament_id = %s LIMIT 1", (tournament,))
    for game in round_games(db, tournament, number):
        db.execute("UPDATE games SET status = 'map_choice' WHERE id = %s", (game["id"],))
        db.execute("SELECT start_game(%s, %s)", (game["id"], map_id))
        db.fetch_all("SELECT * FROM finish_game(%s, %s, 'position')", (game["id"], result))
