"""Турниры: создание, изменение, отмена, регистрация, расписание и турнирная таблица.

Правила статусов и неизменности параметров после начала проверяют триггеры,
регистрацию и запуск — хранимые функции (functions.sql). Здесь — проверка ввода и права ролей.
"""

from __future__ import annotations

from datetime import datetime, timezone

from ..db import Database
from ..errors import AppError, Forbidden, NotFound
from ..game.rules import TIME_CONTROL
from ..maps.service import map_json

STATUSES = ("registration", "in_progress", "finished", "cancelled")

LIST_SQL = """
    SELECT t.id, t.name, t.starts_at, t.status, t.min_players, t.max_players,
           json_build_object('id', o.id, 'username', o.username) AS organizer,
           (SELECT count(*) FROM participations AS p WHERE p.tournament_id = t.id) AS players
    FROM tournaments AS t JOIN users AS o ON o.id = t.organizer_id
"""


def parse_fields(data: dict) -> dict:
    """Проверка параметров турнира из формы создания или изменения."""
    name = (data.get("name") or "").strip()
    if not 1 <= len(name) <= 100:
        raise AppError("Название турнира: от 1 до 100 символов")
    description = (data.get("description") or "").strip()
    if len(description) > 2000:
        raise AppError("Описание — не длиннее 2000 символов")

    try:
        starts_at = datetime.fromisoformat(str(data.get("starts_at")).replace("Z", "+00:00"))
    except ValueError as exc:
        raise AppError("Неверное время начала") from exc
    if starts_at.tzinfo is None:
        starts_at = starts_at.replace(tzinfo=timezone.utc)
    if starts_at <= datetime.now(timezone.utc):
        raise AppError("Время начала должно быть в будущем")

    try:
        min_players, max_players = int(data.get("min_players")), int(data.get("max_players"))
    except (TypeError, ValueError) as exc:
        raise AppError("Укажите минимальное и максимальное число участников") from exc
    if not 4 <= min_players <= max_players <= 16:
        raise AppError("Число участников: от 4 до 16, минимум не больше максимума")

    map_ids = data.get("map_ids") or []
    if not isinstance(map_ids, list) or not map_ids or not all(isinstance(m, int) for m in map_ids):
        raise AppError("Выберите хотя бы одну карту пула")

    random_size = data.get("random_map_size")
    if random_size in ("", None):
        random_size = None
    elif random_size not in TIME_CONTROL:
        raise AppError("Недопустимый размер случайных карт")

    return {"name": name, "description": description, "starts_at": starts_at,
            "min_players": min_players, "max_players": max_players,
            "map_ids": sorted(set(map_ids)), "random_map_size": random_size}


def list_tournaments(db: Database, status: str | None = None) -> list[dict]:
    if status in STATUSES:
        return db.fetch_all(LIST_SQL + " WHERE t.status = %s ORDER BY t.starts_at DESC", (status,))
    return db.fetch_all(LIST_SQL + " ORDER BY t.starts_at DESC")


def get_tournament(db: Database, tournament_id: int) -> dict:
    row = db.fetch_one("SELECT * FROM tournaments WHERE id = %s", (tournament_id,))
    if row is None:
        raise NotFound("Турнир не найден")
    return row


def create(db: Database, organizer_id: int, data: dict) -> int:
    fields = parse_fields(data)
    with db.transaction() as tx:
        tournament_id = tx.scalar("""
            INSERT INTO tournaments (organizer_id, name, description, starts_at,
                                     min_players, max_players, random_map_size)
            VALUES (%(organizer)s, %(name)s, %(description)s, %(starts_at)s,
                    %(min_players)s, %(max_players)s, %(random_map_size)s)
            RETURNING id
        """, {**fields, "organizer": organizer_id})
        tx.execute("SELECT set_tournament_maps(%s, %s)", (tournament_id, fields["map_ids"]))
    return tournament_id


def update(db: Database, user: dict, tournament_id: int, data: dict) -> None:
    tournament = get_tournament(db, tournament_id)
    if tournament["organizer_id"] != user["id"]:
        raise Forbidden("Изменять турнир может только его организатор")
    fields = parse_fields(data)
    with db.transaction() as tx:
        tx.execute("""
            UPDATE tournaments
            SET name = %(name)s, description = %(description)s, starts_at = %(starts_at)s,
                min_players = %(min_players)s, max_players = %(max_players)s,
                random_map_size = %(random_map_size)s
            WHERE id = %(id)s
        """, {**fields, "id": tournament_id})
        tx.execute("SELECT set_tournament_maps(%s, %s)", (tournament_id, fields["map_ids"]))


def can_cancel(user: dict | None, tournament: dict) -> bool:
    """Организатор отменяет турнир до начала, администратор — в любом незавершённом статусе."""
    if user is None:
        return False
    if user["role"] == "admin":
        return tournament["status"] in ("registration", "in_progress")
    return tournament["organizer_id"] == user["id"] and tournament["status"] == "registration"


def cancel(db: Database, user: dict, tournament_id: int) -> None:
    tournament = get_tournament(db, tournament_id)
    if not can_cancel(user, tournament):
        raise Forbidden("Отменить этот турнир нельзя")
    db.execute("UPDATE tournaments SET status = 'cancelled' WHERE id = %s", (tournament_id,))


def register(db: Database, user_id: int, tournament_id: int) -> None:
    db.execute("SELECT register_participant(%s, %s)", (tournament_id, user_id))


def unregister(db: Database, user_id: int, tournament_id: int) -> None:
    db.execute("SELECT unregister_participant(%s, %s)", (tournament_id, user_id))


def details(db: Database, tournament_id: int, user: dict | None) -> dict:
    """Страница турнира; user — None у гостя."""
    t = get_tournament(db, tournament_id)
    organizer = db.fetch_one("SELECT id, username FROM users WHERE id = %s", (t["organizer_id"],))
    maps = db.fetch_all("""
        SELECT m.id, m.name, m.size, m.kind, m.layout, m.author_id
        FROM tournament_maps AS tm JOIN maps AS m ON m.id = tm.map_id
        WHERE tm.tournament_id = %s ORDER BY m.size, m.name
    """, (tournament_id,))
    participants = db.fetch_all("""
        SELECT u.id, u.username, u.rating, p.registered_at
        FROM participations AS p JOIN users AS u ON u.id = p.user_id
        WHERE p.tournament_id = %s ORDER BY p.registered_at
    """, (tournament_id,))
    standings = []
    if t["status"] in ("in_progress", "finished") or (t["status"] == "cancelled" and _has_rounds(db, tournament_id)):
        standings = db.fetch_all("""
            SELECT user_id AS id, username, points, berger, place
            FROM tournament_standings(%s)
        """, (tournament_id,))

    return {
        "id": t["id"],
        "name": t["name"],
        "description": t["description"],
        "starts_at": t["starts_at"],
        "status": t["status"],
        "min_players": t["min_players"],
        "max_players": t["max_players"],
        "random_map_size": t["random_map_size"],
        "organizer": organizer,
        "maps": [map_json(m) for m in maps],
        "participants": participants,
        "rounds": _rounds(db, tournament_id, [p["id"] for p in participants]),
        "standings": standings,
        "is_registered": user is not None and any(p["id"] == user["id"] for p in participants),
        "can_edit": user is not None and t["organizer_id"] == user["id"] and t["status"] == "registration",
        "can_cancel": can_cancel(user, t),
    }


def _has_rounds(db: Database, tournament_id: int) -> bool:
    return bool(db.scalar("SELECT EXISTS (SELECT 1 FROM rounds WHERE tournament_id = %s)", (tournament_id,)))


def _rounds(db: Database, tournament_id: int, participant_ids: list[int]) -> list[dict]:
    """Расписание по турам; участник без партии в туре — свободен от игры."""
    rows = db.fetch_all("""
        SELECT r.number, r.starts_at,
               g.id, g.status, g.result, g.end_reason,
               g.blue_id, ub.username AS blue_name, g.red_id, ur.username AS red_name,
               m.id AS map_id, m.name AS map_name, m.size AS map_size
        FROM rounds AS r
        LEFT JOIN games AS g ON g.round_id = r.id
        LEFT JOIN users AS ub ON ub.id = g.blue_id
        LEFT JOIN users AS ur ON ur.id = g.red_id
        LEFT JOIN maps  AS m ON m.id = g.map_id
        WHERE r.tournament_id = %s
        ORDER BY r.number, g.id
    """, (tournament_id,))
    names = {u["id"]: u["username"] for u in db.fetch_all(
        "SELECT id, username FROM users WHERE id = ANY(%s)", (participant_ids,))}

    rounds: dict[int, dict] = {}
    for row in rows:
        rnd = rounds.setdefault(row["number"], {"number": row["number"], "starts_at": row["starts_at"],
                                                "games": [], "bye": None})
        if row["id"] is None:
            continue
        rnd["games"].append({
            "id": row["id"],
            "status": row["status"],
            "blue": {"id": row["blue_id"], "username": row["blue_name"]},
            "red": {"id": row["red_id"], "username": row["red_name"]},
            "result": None if row["result"] is None else {
                "winner": None if row["result"] == "draw" else row["result"], "reason": row["end_reason"]},
            "map": None if row["map_id"] is None else {
                "id": row["map_id"], "name": row["map_name"], "size": row["map_size"]},
        })
    for rnd in rounds.values():
        playing = {p for g in rnd["games"] for p in (g["blue"]["id"], g["red"]["id"])}
        free = [uid for uid in participant_ids if uid not in playing]
        if free:
            rnd["bye"] = {"id": free[0], "username": names.get(free[0])}
    return list(rounds.values())
