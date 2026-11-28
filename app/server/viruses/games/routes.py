"""REST: просмотр партии и список идущих партий (доступно и гостям)."""

from flask import Blueprint, jsonify

from ..extensions import get_db
from . import service

bp = Blueprint("games", __name__, url_prefix="/api/games")


@bp.get("/live")
def live():
    return jsonify(service.live_games(get_db()))


@bp.get("/<int:game_id>")
def game(game_id: int):
    return jsonify(service.get_game(get_db(), game_id))
