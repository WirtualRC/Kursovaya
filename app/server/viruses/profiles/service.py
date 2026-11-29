"""Профили игроков, статистика, история партий и таблица рейтинга.

Статистика не хранится, а вычисляется по партиям игрока (подраздел 2.2.7).
В рейтинге участвуют незаблокированные игроки (администраторы — нет).
"""

from __future__ import annotations

from ..db import Database
from ..errors import NotFound

RANKED_SQL = """
    SELECT u.id, u.username, u.rating,
           (SELECT count(*) FROM rating_changes AS rc JOIN games AS g ON g.id = rc.game_id
            WHERE rc.user_id = u.id AND g.status = 'finished') AS games,
           rank() OVER (ORDER BY u.rating DESC) AS place
    FROM users AS u
    WHERE u.role = 'player' AND NOT u.blocked
"""


def page_args(limit, offset, max_limit: int = 100) -> tuple[int, int]:
    try:
        limit = min(max(int(limit), 1), max_limit)
        offset = max(int(offset), 0)
    except (TypeError, ValueError):
        limit, offset = 20, 0
    return limit, offset


def rating_table(db: Database, limit: int, offset: int) -> dict:
    items = db.fetch_all(f"SELECT * FROM ({RANKED_SQL}) AS r ORDER BY place, username LIMIT %s OFFSET %s",
                         (limit, offset))
    total = db.scalar("SELECT count(*) FROM users WHERE role = 'player' AND NOT blocked")
    return {"items": items, "total": total}


def find_user(db: Database, username: str) -> dict:
    user = db.fetch_one("SELECT id, username, email, role, rating, blocked FROM users"
                        " WHERE lower(username) = lower(%s)", (username,))
    if user is None:
        raise NotFound("Пользователь не найден")
    return user


def profile(db: Database, username: str, viewer_id: int | None) -> dict:
    user = find_user(db, username)
    uid = user["id"]
    stats = db.fetch_one("""
        SELECT count(*) AS games,
               count(*) FILTER (WHERE result = CASE WHEN blue_id = %(u)s THEN 'blue' ELSE 'red' END) AS wins,
               count(*) FILTER (WHERE result = CASE WHEN blue_id = %(u)s THEN 'red' ELSE 'blue' END) AS losses,
               count(*) FILTER (WHERE result = 'draw') AS draws
        FROM games
        WHERE status = 'finished' AND %(u)s IN (blue_id, red_id)
    """, {"u": uid})
    history = db.fetch_all("""
        SELECT rc.game_id, g.finished_at AS at, rc.rating_after AS rating
        FROM rating_changes AS rc JOIN games AS g ON g.id = rc.game_id
        WHERE rc.user_id = %s AND g.status = 'finished'
        ORDER BY g.finished_at, g.id
    """, (uid,))
    tournaments = db.fetch_all("""
        SELECT t.id, t.name, t.status, t.starts_at, p.points, p.place
        FROM participations AS p JOIN tournaments AS t ON t.id = p.tournament_id
        WHERE p.user_id = %s
        ORDER BY t.starts_at DESC
    """, (uid,))
    place = db.scalar(f"SELECT place FROM ({RANKED_SQL}) AS r WHERE id = %s", (uid,))

    result = {
        "id": uid,
        "username": user["username"],
        "rating": user["rating"],
        "role": user["role"],
        "place": place,
        "blocked": user["blocked"],
        "stats": stats,
        "rating_history": [{"game_id": None, "at": None, "rating": 1500}] + history,
        "tournaments": tournaments,
    }
    if viewer_id == uid:
        result["email"] = user["email"]
    return result


def user_games(db: Database, username: str, limit: int, offset: int) -> dict:
    uid = find_user(db, username)["id"]
    rows = db.fetch_all("""
        SELECT g.id, g.status, g.result, g.end_reason, g.annul_reason, g.finished_at,
               CASE WHEN g.blue_id = %(u)s THEN 'blue' ELSE 'red' END AS color,
               o.id AS opponent_id, o.username AS opponent_name,
               coalesce(orc.rating_before, o.rating) AS opponent_rating,
               rc.rating_before, rc.rating_after,
               m.id AS map_id, m.name AS map_name, m.size AS map_size,
               t.id AS tournament_id, t.name AS tournament_name
        FROM games AS g
        JOIN users AS o ON o.id = CASE WHEN g.blue_id = %(u)s THEN g.red_id ELSE g.blue_id END
        LEFT JOIN rating_changes AS rc ON rc.game_id = g.id AND rc.user_id = %(u)s
        LEFT JOIN rating_changes AS orc ON orc.game_id = g.id AND orc.user_id = o.id
        LEFT JOIN maps AS m ON m.id = g.map_id
        LEFT JOIN rounds AS r ON r.id = g.round_id
        LEFT JOIN tournaments AS t ON t.id = r.tournament_id
        WHERE %(u)s IN (g.blue_id, g.red_id) AND g.status IN ('finished', 'not_played', 'annulled')
        ORDER BY g.finished_at DESC, g.id DESC
        LIMIT %(limit)s OFFSET %(offset)s
    """, {"u": uid, "limit": limit, "offset": offset})
    total = db.scalar("SELECT count(*) FROM games WHERE %(u)s IN (blue_id, red_id)"
                      " AND status IN ('finished', 'not_played', 'annulled')", {"u": uid})

    def outcome(row: dict) -> str:
        if row["result"] == "draw":
            return "draw"
        return "win" if row["result"] == row["color"] else "loss"

    items = [{
        "id": r["id"],
        "color": r["color"],
        "opponent": {"id": r["opponent_id"], "username": r["opponent_name"], "rating": r["opponent_rating"]},
        "outcome": outcome(r),
        "annulled": r["status"] == "annulled",
        "annul_reason": r["annul_reason"],
        "reason": r["end_reason"],
        "map": None if r["map_id"] is None else {"id": r["map_id"], "name": r["map_name"], "size": r["map_size"]},
        "finished_at": r["finished_at"],
        "rating_before": r["rating_before"],
        "rating_after": r["rating_after"],
        "tournament": None if r["tournament_id"] is None else {"id": r["tournament_id"], "name": r["tournament_name"]},
    } for r in rows]
    return {"items": items, "total": total}
