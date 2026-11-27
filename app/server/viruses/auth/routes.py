"""REST: регистрация, вход, выход, текущий пользователь."""

from flask import Blueprint, jsonify, request, session

from ..extensions import get_db
from . import service
from .guards import current_user, login_required, require_user

bp = Blueprint("auth", __name__, url_prefix="/api/auth")


def _login(user: dict):
    session.clear()
    session["user_id"] = user["id"]
    session.permanent = True
    return jsonify(service.user_json(get_db(), user))


@bp.post("/register")
def register():
    data = request.get_json(silent=True) or {}
    user = service.register(get_db(), data.get("username"), data.get("email"), data.get("password"))
    return _login(user)


@bp.post("/login")
def login():
    data = request.get_json(silent=True) or {}
    user = service.authenticate(get_db(), data.get("login"), data.get("password"))
    return _login(user)


@bp.post("/logout")
def logout():
    session.clear()
    return jsonify(ok=True)


@bp.get("/me")
def me():
    user = current_user()
    return jsonify(user=service.user_json(get_db(), user) if user else None)


@bp.patch("/me")
@login_required
def update_me():
    data = request.get_json(silent=True) or {}
    user = service.update_account(
        get_db(), require_user()["id"], data.get("current_password"),
        email=data.get("email"), new_password=data.get("new_password"),
    )
    return jsonify(service.user_json(get_db(), user))
