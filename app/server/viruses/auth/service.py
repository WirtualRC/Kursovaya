"""Регистрация, вход и изменение учётной записи."""

from __future__ import annotations

import re

import psycopg
from werkzeug.security import check_password_hash, generate_password_hash

from ..db import Database
from ..errors import AppError, Conflict, Forbidden

USERNAME_RE = re.compile(r"^[A-Za-zА-Яа-яЁё0-9_]{3,32}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MIN_PASSWORD = 6

# Партия, в которую игрок должен вернуться: идущая, с выбором карты
# или запланированная партия уже начавшегося тура.
ACTIVE_GAME_SQL = """
    SELECT g.id
    FROM games AS g
    LEFT JOIN rounds AS r ON r.id = g.round_id
    LEFT JOIN tournaments AS t ON t.id = r.tournament_id
    WHERE %(user)s IN (g.blue_id, g.red_id)
      AND (g.status IN ('in_progress', 'map_choice')
           OR (g.status = 'scheduled' AND r.starts_at IS NOT NULL AND t.status = 'in_progress'))
    ORDER BY g.status = 'in_progress' DESC, g.id
    LIMIT 1
"""


def validate_username(username: str) -> str:
    username = (username or "").strip()
    if not USERNAME_RE.match(username):
        raise AppError("Имя: от 3 до 32 символов — буквы, цифры и подчёркивание")
    return username


def validate_email(email: str) -> str:
    email = (email or "").strip().lower()
    if len(email) > 254 or not EMAIL_RE.match(email):
        raise AppError("Неверный адрес электронной почты")
    return email


def validate_password(password: str) -> str:
    if not isinstance(password, str) or len(password) < MIN_PASSWORD:
        raise AppError(f"Пароль должен быть не короче {MIN_PASSWORD} символов")
    return password


def user_json(db: Database, user: dict) -> dict:
    """Пользователь для клиента: данные учётной записи и партия, в которую нужно вернуться."""
    return {
        "id": user["id"],
        "username": user["username"],
        "email": user["email"],
        "role": user["role"],
        "rating": user["rating"],
        "active_game_id": db.scalar(ACTIVE_GAME_SQL, {"user": user["id"]}),
    }


def register(db: Database, username: str, email: str, password: str) -> dict:
    username = validate_username(username)
    email = validate_email(email)
    validate_password(password)
    try:
        return db.fetch_one(
            "INSERT INTO users (username, email, password_hash) VALUES (%s, %s, %s)"
            " RETURNING id, username, email, role, rating, blocked",
            (username, email, generate_password_hash(password)),
        )
    except psycopg.errors.UniqueViolation as exc:
        field = "Имя пользователя" if "username" in str(exc.diag.constraint_name) else "Адрес электронной почты"
        raise Conflict(f"{field} уже занят") from exc


def authenticate(db: Database, login: str, password: str) -> dict:
    login = (login or "").strip()
    user = db.fetch_one(
        "SELECT * FROM users WHERE lower(username) = lower(%(login)s) OR lower(email) = lower(%(login)s)",
        {"login": login},
    )
    if user is None or not check_password_hash(user["password_hash"], password or ""):
        raise AppError("Неверное имя пользователя или пароль")
    if user["blocked"]:
        raise Forbidden("Учётная запись заблокирована администратором")
    return user


def update_account(db: Database, user_id: int, current_password: str,
                   email: str | None = None, new_password: str | None = None) -> dict:
    stored = db.scalar("SELECT password_hash FROM users WHERE id = %s", (user_id,))
    if not check_password_hash(stored, current_password or ""):
        raise AppError("Текущий пароль указан неверно")

    changes, params = [], []
    if email:
        changes.append("email = %s")
        params.append(validate_email(email))
    if new_password:
        changes.append("password_hash = %s")
        params.append(generate_password_hash(validate_password(new_password)))
    if not changes:
        raise AppError("Нечего изменять")

    try:
        return db.fetch_one(
            f"UPDATE users SET {', '.join(changes)} WHERE id = %s"
            " RETURNING id, username, email, role, rating, blocked",
            (*params, user_id),
        )
    except psycopg.errors.UniqueViolation as exc:
        raise Conflict("Адрес электронной почты уже занят") from exc
