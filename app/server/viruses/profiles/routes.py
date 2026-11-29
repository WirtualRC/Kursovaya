"""REST: таблица рейтинга, профиль и история партий игрока (доступно и гостям)."""

from flask import Blueprint, jsonify, request

from ..auth.guards import current_user
from ..extensions import get_db
from . import service

bp = Blueprint("profiles", __name__, url_prefix="/api")


@bp.get("/rating")
def rating():
    limit, offset = service.page_args(request.args.get("limit", 50), request.args.get("offset", 0))
    return jsonify(service.rating_table(get_db(), limit, offset))


@bp.get("/users/<username>")
def profile(username: str):
    return jsonify(service.profile(get_db(), username, (current_user() or {}).get("id")))


@bp.get("/users/<username>/games")
def games(username: str):
    limit, offset = service.page_args(request.args.get("limit", 20), request.args.get("offset", 0))
    return jsonify(service.user_games(get_db(), username, limit, offset))
