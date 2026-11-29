"""REST: пул карт, размеры поля, собственные карты и генерация схемы для редактора."""

from flask import Blueprint, jsonify, request

from ..auth.guards import login_required, require_user
from ..extensions import get_db
from . import service

bp = Blueprint("maps", __name__, url_prefix="/api/maps")


@bp.get("")
def pool():
    return jsonify(service.pool_maps(get_db()))


@bp.get("/sizes")
def sizes():
    return jsonify(service.sizes())


@bp.post("/generate")
@login_required
def generate():
    data = request.get_json(silent=True) or {}
    return jsonify(layout=service.generate(data.get("size"), data.get("removal")))


@bp.get("/mine")
@login_required
def mine():
    return jsonify(service.custom_maps(get_db(), require_user()["id"]))


@bp.post("/custom")
@login_required
def add_custom():
    data = request.get_json(silent=True) or {}
    return jsonify(service.add_custom_map(get_db(), require_user()["id"], data.get("name"), data.get("layout"))), 201
