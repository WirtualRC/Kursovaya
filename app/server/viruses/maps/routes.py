"""REST: пул карт и допустимые размеры поля."""

from flask import Blueprint, jsonify

from ..auth.guards import login_required
from ..extensions import get_db
from . import service

bp = Blueprint("maps", __name__, url_prefix="/api/maps")


@bp.get("")
@login_required
def pool():
    return jsonify(service.pool_maps(get_db()))


@bp.get("/sizes")
def sizes():
    return jsonify(service.sizes())
