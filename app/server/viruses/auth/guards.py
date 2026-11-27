"""Текущий пользователь и проверка прав.

Сессия хранит только id пользователя. Пользователь читается из базы на каждом
запросе, поэтому блокировка администратором действует сразу, а не после перевхода.
"""

from __future__ import annotations

from functools import wraps

from flask import g, session

from ..errors import Forbidden, Unauthorized
from ..extensions import get_db


def current_user() -> dict | None:
    if "user" not in g:
        g.user = None
        user_id = session.get("user_id")
        if user_id is not None:
            user = get_db().fetch_one(
                "SELECT id, username, email, role, rating, blocked FROM users WHERE id = %s", (user_id,))
            if user is None or user["blocked"]:
                session.clear()
            else:
                g.user = user
    return g.user


def require_user() -> dict:
    user = current_user()
    if user is None:
        raise Unauthorized("Войдите в систему")
    return user


def login_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        require_user()
        return view(*args, **kwargs)

    return wrapper


def admin_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        if require_user()["role"] != "admin":
            raise Forbidden("Доступно только администратору")
        return view(*args, **kwargs)

    return wrapper
