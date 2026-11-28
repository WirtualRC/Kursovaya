"""REST: функции администратора. Таблицы принимают параметры фильтров, sort, order, limit, offset."""

from flask import Blueprint, current_app, jsonify, request

from ..auth.guards import admin_required, require_user
from ..extensions import get_db
from ..maps import service as maps
from . import service

bp = Blueprint("admin", __name__, url_prefix="/api/admin")


# ---------------------------------------------------------------- пользователи

@bp.get("/users")
@admin_required
def users():
    return jsonify(service.users(get_db(), request.args))


@bp.post("/users/<int:user_id>/block")
@admin_required
def block(user_id: int):
    service.set_blocked(get_db(), require_user()["id"], user_id, True)
    return jsonify(ok=True)


@bp.post("/users/<int:user_id>/unblock")
@admin_required
def unblock(user_id: int):
    service.set_blocked(get_db(), require_user()["id"], user_id, False)
    return jsonify(ok=True)


@bp.post("/users/<int:user_id>/role")
@admin_required
def set_role(user_id: int):
    data = request.get_json(silent=True) or {}
    service.set_role(get_db(), require_user()["id"], user_id, data.get("role"))
    return jsonify(ok=True)


# ---------------------------------------------------------------- партии

@bp.get("/games")
@admin_required
def games():
    return jsonify(service.games(get_db(), request.args))


@bp.post("/games/<int:game_id>/annul")
@admin_required
def annul(game_id: int):
    data = request.get_json(silent=True) or {}
    service.annul_game(get_db(), game_id, data.get("reason"))
    return jsonify(ok=True)


# ---------------------------------------------------------------- карты

@bp.get("/maps")
@admin_required
def all_maps():
    return jsonify(service.maps(get_db(), request.args))


@bp.post("/maps")
@admin_required
def add_map():
    data = request.get_json(silent=True) or {}
    return jsonify(maps.add_pool_map(get_db(), data.get("name"), data.get("layout"))), 201


@bp.post("/maps/<int:map_id>/disable")
@admin_required
def disable_map(map_id: int):
    maps.set_active(get_db(), map_id, False)
    return jsonify(ok=True)


@bp.post("/maps/<int:map_id>/enable")
@admin_required
def enable_map(map_id: int):
    maps.set_active(get_db(), map_id, True)
    return jsonify(ok=True)


# ---------------------------------------------------------------- турниры, журнал, статистика

@bp.get("/tournaments")
@admin_required
def all_tournaments():
    return jsonify(service.tournaments(get_db(), request.args))


@bp.get("/rating-changes")
@admin_required
def rating_changes():
    return jsonify(service.rating_changes(get_db(), request.args))


@bp.get("/stats")
@admin_required
def stats():
    return jsonify(service.stats(get_db(), current_app.extensions["realtime"].hub.online_count()))
