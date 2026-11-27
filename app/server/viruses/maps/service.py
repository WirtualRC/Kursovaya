"""Карты: пул карт, случайные карты, добавление карт администратором."""

from __future__ import annotations

import json
import random

import psycopg
from psycopg.types.json import Jsonb

from ..db import Database, Transaction
from ..errors import AppError, Conflict, NotFound
from ..game.mapgen import generate_layout
from ..game.mapschema import LayoutError, validate_layout
from ..game.rules import SIZES, TIME_CONTROL

MAP_COLUMNS = "id, name, size, kind, layout, active"


def map_json(row: dict) -> dict:
    initial, increment = TIME_CONTROL[row["size"]]
    return {
        "id": row["id"],
        "name": row["name"],
        "size": row["size"],
        "kind": row["kind"],
        "layout": row["layout"],
        "initial_time": initial,
        "increment": increment,
    }


def sizes() -> list[dict]:
    return [{"size": s, "initial_time": TIME_CONTROL[s][0], "increment": TIME_CONTROL[s][1]} for s in SIZES]


def pool_maps(db: Database) -> list[dict]:
    rows = db.fetch_all(f"SELECT {MAP_COLUMNS} FROM maps WHERE kind = 'pool' AND active ORDER BY size, name")
    return [map_json(r) for r in rows]


def get_map(db: Database | Transaction, map_id: int) -> dict:
    row = db.fetch_one(f"SELECT {MAP_COLUMNS} FROM maps WHERE id = %s", (map_id,))
    if row is None:
        raise NotFound("Карта не найдена")
    return row


def create_random_map(tx: Database | Transaction, size: int, rng: random.Random | None = None) -> dict:
    """Сгенерировать случайную карту (алгоритм 3.2.3) и сохранить её до начала партии."""
    if size not in TIME_CONTROL:
        raise AppError("Недопустимый размер поля")
    layout = generate_layout(size, rng=rng)
    return tx.fetch_one(
        f"INSERT INTO maps (size, layout, kind) VALUES (%s, %s, 'random') RETURNING {MAP_COLUMNS}",
        (size, Jsonb(layout)),
    )


def add_pool_map(db: Database, name: str, layout) -> dict:
    """Добавить карту в пул. Схема поля проверяется по условию целостности 11."""
    name = (name or "").strip()
    if not name or len(name) > 64:
        raise AppError("Название карты: от 1 до 64 символов")
    if isinstance(layout, str):
        try:
            layout = json.loads(layout)
        except ValueError as exc:
            raise AppError("Файл схемы — не JSON") from exc
    try:
        checked = validate_layout(layout)
    except LayoutError as exc:
        raise AppError(f"Схема поля не прошла проверку: {exc}") from exc
    try:
        row = db.fetch_one(
            f"INSERT INTO maps (size, name, layout, kind) VALUES (%s, %s, %s, 'pool') RETURNING {MAP_COLUMNS}",
            (checked.size, name, Jsonb(checked.to_dict())),
        )
    except psycopg.errors.UniqueViolation as exc:
        raise Conflict("Карта с таким названием уже есть") from exc
    return map_json(row)


def set_active(db: Database, map_id: int, active: bool) -> None:
    if db.execute("UPDATE maps SET active = %s WHERE id = %s AND kind = 'pool'", (active, map_id)) == 0:
        raise NotFound("Карта не найдена")
