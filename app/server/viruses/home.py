"""REST: данные главной страницы (доступно и гостям) и поиск игроков по имени."""

from __future__ import annotations

from flask import Blueprint, current_app, jsonify, request

from .auth.guards import current_user, login_required
from .extensions import get_db
from .games.service import live_games

bp = Blueprint("home", __name__, url_prefix="/api")


def _online() -> set[int]:
    return current_app.extensions["realtime"].hub.online_users()


@bp.get("/home")
def home():
    """Счётчики платформы, идущие партии, ближайшие турниры и лучшие игроки."""
    db = get_db()
    counts = db.fetch_one("""
        SELECT (SELECT count(*) FROM users WHERE role = 'player' AND NOT blocked) AS players,
               (SELECT count(*) FROM games WHERE status = 'finished') AS games_finished,
               (SELECT count(*) FROM games WHERE status = 'in_progress') AS games_live,
               (SELECT count(*) FROM tournaments WHERE status IN ('registration', 'in_progress')) AS tournaments_open
    """)
    counts["online"] = len(_online())
    tournaments = db.fetch_all("""
        SELECT t.id, t.name, t.starts_at, t.status, t.max_players,
               (SELECT count(*) FROM participations AS p WHERE p.tournament_id = t.id) AS players
        FROM tournaments AS t
        WHERE t.status IN ('registration', 'in_progress')
        ORDER BY t.status = 'in_progress' DESC, t.starts_at
        LIMIT 3
    """)
    top = db.fetch_all("""
        SELECT u.id, u.username, u.rating
        FROM users AS u
        WHERE u.role = 'player' AND NOT u.blocked
          AND EXISTS (SELECT 1 FROM rating_changes AS rc WHERE rc.user_id = u.id)
        ORDER BY u.rating DESC, u.username
        LIMIT 5
    """)
    return jsonify(stats=counts, live=live_games(db)[:3], tournaments=tournaments, top=top)


@bp.get("/users/search")
@login_required
def search_users():
    """Поиск соперника для вызова: имя начинается с запроса или содержит его; сначала — кто в сети."""
    q = (request.args.get("q") or "").strip()
    if not q:
        return jsonify([])
    me = current_user()["id"]
    pattern = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    rows = get_db().fetch_all("""
        SELECT id, username, rating
        FROM users
        WHERE NOT blocked AND id <> %(me)s AND username ILIKE '%%' || %(p)s || '%%'
        ORDER BY lower(username) LIKE lower(%(p)s) || '%%' DESC, lower(username)
        LIMIT 20
    """, {"me": me, "p": pattern})
    online = _online()
    result = [{**r, "online": r["id"] in online} for r in rows]
    result.sort(key=lambda r: not r["online"])  # сортировка устойчивая: порядок по имени сохраняется
    return jsonify(result[:10])
