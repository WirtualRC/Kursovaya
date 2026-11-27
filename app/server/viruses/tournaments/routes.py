"""REST: турниры."""

from flask import Blueprint, jsonify, request

from ..auth.guards import login_required, require_user
from ..extensions import get_db
from . import service

bp = Blueprint("tournaments", __name__, url_prefix="/api/tournaments")


@bp.get("")
@login_required
def index():
    return jsonify(service.list_tournaments(get_db(), request.args.get("status")))


@bp.post("")
@login_required
def create():
    tournament_id = service.create(get_db(), require_user()["id"], request.get_json(silent=True) or {})
    return jsonify(id=tournament_id), 201


@bp.get("/<int:tournament_id>")
@login_required
def show(tournament_id: int):
    return jsonify(service.details(get_db(), tournament_id, require_user()))


@bp.patch("/<int:tournament_id>")
@login_required
def update(tournament_id: int):
    service.update(get_db(), require_user(), tournament_id, request.get_json(silent=True) or {})
    return jsonify(ok=True)


@bp.post("/<int:tournament_id>/cancel")
@login_required
def cancel(tournament_id: int):
    service.cancel(get_db(), require_user(), tournament_id)
    return jsonify(ok=True)


@bp.post("/<int:tournament_id>/register")
@login_required
def register(tournament_id: int):
    service.register(get_db(), require_user()["id"], tournament_id)
    return jsonify(ok=True)


@bp.post("/<int:tournament_id>/unregister")
@login_required
def unregister(tournament_id: int):
    service.unregister(get_db(), require_user()["id"], tournament_id)
    return jsonify(ok=True)
