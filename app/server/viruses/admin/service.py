"""Администрирование: учётные записи, пул карт, общая статистика."""

from __future__ import annotations

from ..db import Database
from ..errors import AppError, NotFound
from ..maps.service import map_json


def users(db: Database, query: str = "") -> list[dict]:
    return db.fetch_all("""
        SELECT u.id, u.username, u.email, u.role, u.rating, u.blocked,
               (SELECT count(*) FROM games AS g
                WHERE g.status = 'finished' AND u.id IN (g.blue_id, g.red_id)) AS games
        FROM users AS u
        WHERE %(q)s = '' OR u.username ILIKE '%%' || %(q)s || '%%' OR u.email ILIKE '%%' || %(q)s || '%%'
        ORDER BY u.username
    """, {"q": (query or "").strip()})


def set_blocked(db: Database, admin_id: int, user_id: int, blocked: bool) -> None:
    if user_id == admin_id:
        raise AppError("Нельзя заблокировать самого себя")
    if db.execute("UPDATE users SET blocked = %s WHERE id = %s", (blocked, user_id)) == 0:
        raise NotFound("Пользователь не найден")


def pool_maps(db: Database) -> list[dict]:
    rows = db.fetch_all("""
        SELECT m.id, m.name, m.size, m.kind, m.layout, m.active,
               (SELECT count(*) FROM games AS g WHERE g.map_id = m.id) AS games
        FROM maps AS m
        WHERE m.kind = 'pool'
        ORDER BY m.size, m.name
    """)
    return [{**map_json(r), "active": r["active"], "games": r["games"]} for r in rows]


def stats(db: Database) -> dict:
    row = db.fetch_one("""
        SELECT (SELECT count(*) FROM users) AS users,
               (SELECT count(*) FROM users WHERE blocked) AS blocked_users,
               (SELECT count(*) FROM games WHERE status = 'finished') AS games_finished,
               (SELECT count(*) FROM games WHERE status = 'in_progress') AS games_live,
               (SELECT count(*) FROM maps WHERE kind = 'pool' AND active) AS pool_maps
    """)
    by_status = {r["status"]: r["count"] for r in db.fetch_all(
        "SELECT status, count(*) FROM tournaments GROUP BY status")}
    row["tournaments"] = {s: by_status.get(s, 0) for s in ("registration", "in_progress", "finished", "cancelled")}
    return row
