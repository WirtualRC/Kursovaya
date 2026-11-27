"""REST: функции администратора."""

from flask import Blueprint, jsonify, request

from ..auth.guards import admin_required, require_user
from ..extensions import get_db
from ..maps import service as maps
from ..tournaments import service as tournaments
from . import service

bp = Blueprint("admin", __name__, url_prefix="/api/admin")


@bp.get("/users")
@admin_required
def users():
    return jsonify(service.users(get_db(), request.args.get("q", "")))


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


@bp.get("/maps")
@admin_required
def pool_maps():
    return jsonify(service.pool_maps(get_db()))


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


@bp.get("/tournaments")
@admin_required
def all_tournaments():
    return jsonify(tournaments.list_tournaments(get_db()))


@bp.get("/stats")
@admin_required
def stats():
    return jsonify(service.stats(get_db()))
