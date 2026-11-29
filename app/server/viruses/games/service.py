"""Партии из базы данных: данные для просмотра, воспроизведения и списка идущих партий."""

from __future__ import annotations

from ..db import Database, Transaction
from ..errors import NotFound
from ..game.record import color_of, parse_record, series_of
from ..maps.service import map_json

GAME_SQL = """
    SELECT g.*,
           ub.username AS blue_name, ur.username AS red_name,
           coalesce(rb.rating_before, ub.rating) AS blue_rating,
           coalesce(rr.rating_before, ur.rating) AS red_rating,
           rb.rating_after AS blue_after, rr.rating_after AS red_after,
           m.name AS map_name, m.size AS map_size, m.kind AS map_kind, m.layout AS map_layout,
           t.id AS tournament_id, t.name AS tournament_name, ro.number AS round_number
    FROM games AS g
    JOIN users AS ub ON ub.id = g.blue_id
    JOIN users AS ur ON ur.id = g.red_id
    LEFT JOIN rating_changes AS rb ON rb.game_id = g.id AND rb.user_id = g.blue_id
    LEFT JOIN rating_changes AS rr ON rr.game_id = g.id AND rr.user_id = g.red_id
    LEFT JOIN maps AS m ON m.id = g.map_id
    LEFT JOIN rounds AS ro ON ro.id = g.round_id
    LEFT JOIN tournaments AS t ON t.id = ro.tournament_id
"""


def actions_json(record: str) -> list[dict]:
    """Запись партии в виде списка действий для клиента."""
    return [
        {
            "n": n,
            "series": series_of(n),
            "color": color_of(n),
            "cell": list(entry.cell),
            "kind": "capture" if entry.capture else "place",
            "clock": entry.clock,
        }
        for n, entry in enumerate(parse_record(record), start=1)
    ]


def result_json(result: str | None, reason: str | None) -> dict | None:
    if result is None:
        return None
    return {"winner": None if result == "draw" else result, "reason": reason}


def load_game_row(db: Database | Transaction, game_id: int) -> dict:
    row = db.fetch_one(GAME_SQL + " WHERE g.id = %s", (game_id,))
    if row is None:
        raise NotFound("Партия не найдена")
    return row


def game_json(row: dict) -> dict:
    """GameView без live-полей (контракт в app/API.md)."""
    game_map = None
    if row["map_id"] is not None:
        game_map = map_json({"id": row["map_id"], "name": row["map_name"], "size": row["map_size"],
                             "kind": row["map_kind"], "layout": row["map_layout"]})
    rating_changes = None
    if row["blue_after"] is not None:
        rating_changes = {
            "blue": {"before": row["blue_rating"], "after": row["blue_after"]},
            "red": {"before": row["red_rating"], "after": row["red_after"]},
        }
    return {
        "id": row["id"],
        "status": row["status"],
        "blue": {"id": row["blue_id"], "username": row["blue_name"], "rating": row["blue_rating"]},
        "red": {"id": row["red_id"], "username": row["red_name"], "rating": row["red_rating"]},
        "map": game_map,
        "initial_time": row["initial_time"],
        "increment": None if row["increment"] is None else float(row["increment"]),
        "actions": actions_json(row["record"]),
        "started_at": row["started_at"],
        "finished_at": row["finished_at"],
        "result": result_json(row["result"], row["end_reason"]),
        "rating_changes": rating_changes,
        "tournament": None if row["tournament_id"] is None else {
            "id": row["tournament_id"], "name": row["tournament_name"], "round": row["round_number"]},
        "annul_reason": row["annul_reason"],
    }


def get_game(db: Database, game_id: int) -> dict:
    return game_json(load_game_row(db, game_id))


def live_games(db: Database) -> list[dict]:
    rows = db.fetch_all(GAME_SQL + " WHERE g.status = 'in_progress' ORDER BY g.started_at DESC")
    result = []
    for row in rows:
        played = len(row["record"].split()) if row["record"] else 0
        result.append({
            "id": row["id"],
            "blue": {"id": row["blue_id"], "username": row["blue_name"], "rating": row["blue_rating"]},
            "red": {"id": row["red_id"], "username": row["red_name"], "rating": row["red_rating"]},
            "map": {"id": row["map_id"], "name": row["map_name"], "size": row["map_size"]},
            "series": series_of(played + 1),
            "started_at": row["started_at"],
            "tournament": None if row["tournament_id"] is None else {
                "id": row["tournament_id"], "name": row["tournament_name"]},
        })
    return result
