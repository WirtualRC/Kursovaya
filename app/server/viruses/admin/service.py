"""Администрирование: учётные записи, партии (аннулирование), карты, турниры, журнал рейтинга, статистика.

Все таблицы — постраничные, с фильтрами и сортировкой (см. listing.py).
"""

from __future__ import annotations

from ..db import Database
from ..errors import AppError, NotFound
from ..maps.service import map_json
from .listing import Listing, flag, integer, text

ROLES = ("player", "admin")
GAME_STATUSES = ("scheduled", "map_choice", "in_progress", "finished", "not_played", "annulled")
END_REASONS = ("position", "timeout", "resign", "agreement", "technical", "no_show")
MAP_KINDS = ("pool", "custom", "random")
TOURNAMENT_STATUSES = ("registration", "in_progress", "finished", "cancelled")


def _like(value: str) -> str:
    """Шаблон ILIKE: подстрока без учёта регистра (служебные символы экранируются)."""
    return "%" + value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


# ---------------------------------------------------------------- пользователи

def users(db: Database, args) -> dict:
    listing = Listing(
        sql="""
            SELECT u.id, u.username, u.email, u.role, u.rating, u.blocked,
                   (SELECT count(*) FROM games AS g
                    WHERE g.status = 'finished' AND u.id IN (g.blue_id, g.red_id)) AS games,
                   (SELECT max(g.finished_at) FROM games AS g
                    WHERE g.status = 'finished' AND u.id IN (g.blue_id, g.red_id)) AS last_game_at,
                   (SELECT count(*) FROM tournaments AS t WHERE t.organizer_id = u.id) AS tournaments
            FROM users AS u
        """,
        sorts={"id": "id", "username": "lower(username)", "email": "email", "role": "role",
               "rating": "rating", "games": "games", "last_game_at": "last_game_at", "blocked": "blocked"},
        default_sort="username", default_order="asc",
    )
    if q := text(args, "q"):
        listing.filter("(username ILIKE %(q)s OR email ILIKE %(q)s)", q=_like(q))
    if (role := text(args, "role")) in ROLES:
        listing.filter("role = %(role)s", role=role)
    if (blocked := flag(args, "blocked")) is not None:
        listing.filter("blocked = %(blocked)s", blocked=blocked)
    return listing.fetch(db, args)


def set_blocked(db: Database, admin_id: int, user_id: int, blocked: bool) -> None:
    if user_id == admin_id:
        raise AppError("Нельзя заблокировать самого себя")
    if db.execute("UPDATE users SET blocked = %s WHERE id = %s", (blocked, user_id)) == 0:
        raise NotFound("Пользователь не найден")


def set_role(db: Database, admin_id: int, user_id: int, role: str) -> None:
    if role not in ROLES:
        raise AppError("Роль: player или admin")
    if user_id == admin_id:
        raise AppError("Нельзя изменить собственную роль")
    if db.execute("UPDATE users SET role = %s WHERE id = %s", (role, user_id)) == 0:
        raise NotFound("Пользователь не найден")


# ---------------------------------------------------------------- партии

GAMES_SQL = """
    SELECT g.id, g.status, g.result, g.end_reason, g.annul_reason,
           g.started_at, g.finished_at, g.round_id IS NOT NULL AS in_tournament,
           CASE WHEN g.record = '' THEN 0 ELSE array_length(string_to_array(g.record, ' '), 1) END AS actions,
           json_build_object('id', ub.id, 'username', ub.username) AS blue,
           json_build_object('id', ur.id, 'username', ur.username) AS red,
           ub.username AS blue_name, ur.username AS red_name,
           CASE WHEN m.id IS NULL THEN NULL
                ELSE json_build_object('id', m.id, 'name', m.name, 'size', m.size, 'kind', m.kind) END AS map,
           m.id AS map_id, m.size AS map_size, m.kind AS map_kind,
           CASE WHEN t.id IS NULL THEN NULL
                ELSE json_build_object('id', t.id, 'name', t.name, 'round', r.number) END AS tournament,
           t.id AS tournament_id
    FROM games AS g
    JOIN users AS ub ON ub.id = g.blue_id
    JOIN users AS ur ON ur.id = g.red_id
    LEFT JOIN maps AS m ON m.id = g.map_id
    LEFT JOIN rounds AS r ON r.id = g.round_id
    LEFT JOIN tournaments AS t ON t.id = r.tournament_id
"""

GAME_FIELDS = ("id", "status", "result", "end_reason", "annul_reason", "started_at", "finished_at",
               "in_tournament", "actions", "blue", "red", "map", "tournament")


def games(db: Database, args) -> dict:
    listing = Listing(
        sql=GAMES_SQL,
        sorts={"id": "id", "started_at": "started_at", "finished_at": "finished_at", "actions": "actions",
               "status": "status", "map": "map_size", "blue": "lower(blue_name)", "red": "lower(red_name)"},
        default_sort="id",
    )
    if q := text(args, "q"):
        listing.filter("(blue_name ILIKE %(q)s OR red_name ILIKE %(q)s)", q=_like(q))
    if (status := text(args, "status")) in GAME_STATUSES:
        listing.filter("status = %(status)s", status=status)
    if (reason := text(args, "reason")) in END_REASONS:
        listing.filter("end_reason = %(reason)s", reason=reason)
    kind = text(args, "kind")
    if kind == "tournament":
        listing.filter("in_tournament")
    elif kind == "ordinary":
        listing.filter("NOT in_tournament")
    if (map_id := integer(args, "map_id")) is not None:
        listing.filter("map_id = %(map_id)s", map_id=map_id)
    if (size := integer(args, "size")) is not None:
        listing.filter("map_size = %(size)s", size=size)
    if (tournament_id := integer(args, "tournament_id")) is not None:
        listing.filter("tournament_id = %(tournament_id)s", tournament_id=tournament_id)
    if date_from := text(args, "from"):
        listing.filter("coalesce(finished_at, started_at) >= %(date_from)s::date", date_from=date_from)
    if date_to := text(args, "to"):
        listing.filter("coalesce(finished_at, started_at) < %(date_to)s::date + 1", date_to=date_to)
    page = listing.fetch(db, args)
    page["items"] = [{k: row[k] for k in GAME_FIELDS} for row in page["items"]]
    return page


def annul_game(db: Database, game_id: int, reason: str) -> None:
    """Аннулирование партии: хранимая функция пересчитывает рейтинги, очки и места."""
    reason = (reason or "").strip()
    if len(reason) > 200:
        raise AppError("Причина — не длиннее 200 символов")
    db.execute("SELECT annul_game(%s, %s)", (game_id, reason))


# ---------------------------------------------------------------- карты

def maps(db: Database, args) -> dict:
    listing = Listing(
        sql="""
            SELECT m.id, m.name, m.size, m.kind, m.layout, m.active, m.author_id,
                   a.username AS author_name,
                   (SELECT count(*) FROM games AS g WHERE g.map_id = m.id) AS games,
                   (SELECT count(*) FROM tournament_maps AS tm WHERE tm.map_id = m.id) AS tournaments
            FROM maps AS m LEFT JOIN users AS a ON a.id = m.author_id
        """,
        sorts={"id": "id", "name": "lower(name)", "size": "size", "games": "games",
               "tournaments": "tournaments", "active": "active", "author": "lower(author_name)"},
        default_sort="size", default_order="asc",
    )
    kind = text(args, "kind") or "pool"
    if kind in MAP_KINDS:
        listing.filter("kind = %(kind)s", kind=kind)
    if q := text(args, "q"):
        listing.filter("(name ILIKE %(q)s OR author_name ILIKE %(q)s)", q=_like(q))
    if (size := integer(args, "size")) is not None:
        listing.filter("size = %(size)s", size=size)
    if (active := flag(args, "active")) is not None:
        listing.filter("active = %(active)s", active=active)
    page = listing.fetch(db, args)
    page["items"] = [{
        **map_json(r), "active": r["active"], "games": r["games"], "tournaments": r["tournaments"],
        "author": None if r["author_id"] is None else {"id": r["author_id"], "username": r["author_name"]},
    } for r in page["items"]]
    return page


# ---------------------------------------------------------------- турниры

def tournaments(db: Database, args) -> dict:
    listing = Listing(
        sql="""
            SELECT t.id, t.name, t.starts_at, t.status, t.min_players, t.max_players, t.random_map_size,
                   json_build_object('id', o.id, 'username', o.username) AS organizer,
                   o.username AS organizer_name,
                   (SELECT count(*) FROM participations AS p WHERE p.tournament_id = t.id) AS players,
                   (SELECT count(*) FROM games AS g JOIN rounds AS r ON r.id = g.round_id
                    WHERE r.tournament_id = t.id) AS games
            FROM tournaments AS t JOIN users AS o ON o.id = t.organizer_id
        """,
        sorts={"id": "id", "name": "lower(name)", "starts_at": "starts_at", "status": "status",
               "players": "players", "organizer": "lower(organizer_name)"},
        default_sort="starts_at",
    )
    if q := text(args, "q"):
        listing.filter("(name ILIKE %(q)s OR organizer_name ILIKE %(q)s)", q=_like(q))
    if (status := text(args, "status")) in TOURNAMENT_STATUSES:
        listing.filter("status = %(status)s", status=status)
    page = listing.fetch(db, args)
    for row in page["items"]:
        row.pop("organizer_name")
    return page


# ---------------------------------------------------------------- журнал изменений рейтинга

def rating_changes(db: Database, args) -> dict:
    listing = Listing(
        sql="""
            SELECT rc.game_id AS id, rc.game_id, rc.rating_before, rc.rating_after,
                   rc.rating_after - rc.rating_before AS delta,
                   g.finished_at AS at, g.status = 'annulled' AS annulled,
                   json_build_object('id', u.id, 'username', u.username) AS user,
                   u.username AS user_name, u.id AS user_id,
                   json_build_object('id', o.id, 'username', o.username) AS opponent
            FROM rating_changes AS rc
            JOIN games AS g ON g.id = rc.game_id
            JOIN users AS u ON u.id = rc.user_id
            JOIN users AS o ON o.id = CASE WHEN g.blue_id = rc.user_id THEN g.red_id ELSE g.blue_id END
        """,
        sorts={"at": "at", "delta": "delta", "rating_after": "rating_after", "user": "lower(user_name)",
               "game_id": "game_id"},
        default_sort="at",
    )
    if q := text(args, "q"):
        listing.filter("user_name ILIKE %(q)s", q=_like(q))
    if (game_id := integer(args, "game_id")) is not None:
        listing.filter("game_id = %(game_id)s", game_id=game_id)
    if (annulled := flag(args, "annulled")) is not None:
        listing.filter("annulled = %(annulled)s", annulled=annulled)
    page = listing.fetch(db, args)
    for row in page["items"]:
        row.pop("user_name")
        row.pop("user_id")
        row.pop("id")
    return page


# ---------------------------------------------------------------- статистика

def stats(db: Database, online: int) -> dict:
    row = db.fetch_one("""
        SELECT (SELECT count(*) FROM users) AS users,
               (SELECT count(*) FROM users WHERE blocked) AS blocked_users,
               (SELECT count(*) FROM users WHERE role = 'admin') AS admins,
               (SELECT count(*) FROM games WHERE status = 'finished') AS games_finished,
               (SELECT count(*) FROM games WHERE status = 'in_progress') AS games_live,
               (SELECT count(*) FROM games WHERE status = 'annulled') AS games_annulled,
               (SELECT count(*) FROM games WHERE status = 'not_played') AS games_not_played,
               (SELECT count(*) FROM maps WHERE kind = 'pool' AND active) AS pool_maps,
               (SELECT count(*) FROM maps WHERE kind = 'custom') AS custom_maps,
               (SELECT count(*) FROM maps WHERE kind = 'random') AS random_maps
    """)
    by_status = {r["status"]: r["count"] for r in db.fetch_all(
        "SELECT status, count(*) FROM tournaments GROUP BY status")}
    row["tournaments"] = {s: by_status.get(s, 0) for s in TOURNAMENT_STATUSES}
    row["online"] = online
    # Сыгранные партии по дням за последние 30 дней (дни без партий — с нулём).
    row["games_by_day"] = db.fetch_all("""
        SELECT d::date AS day, count(g.id) AS games
        FROM generate_series(current_date - 29, current_date, interval '1 day') AS d
        LEFT JOIN games AS g ON g.status = 'finished' AND g.finished_at::date = d::date
        GROUP BY d ORDER BY d
    """)
    row["end_reasons"] = db.fetch_all("""
        SELECT end_reason AS reason, count(*) FROM games
        WHERE status = 'finished' GROUP BY end_reason ORDER BY count(*) DESC
    """)
    return row
