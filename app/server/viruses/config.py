"""Настройки приложения. Значения берутся из переменных окружения (файл .env)."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

SERVER_DIR = Path(__file__).resolve().parent.parent
load_dotenv(SERVER_DIR / ".env")


def _int(name: str, default: int) -> int:
    return int(os.environ.get(name, default))


def load_config() -> dict:
    return {
        "SECRET_KEY": os.environ.get("SECRET_KEY", "dev"),
        "DATABASE_URL": os.environ.get("DATABASE_URL", ""),
        "DB_SCHEMA": os.environ.get("DB_SCHEMA", "public"),
        "SESSION_COOKIE_HTTPONLY": True,
        "SESSION_COOKIE_SAMESITE": "Lax",
        "SESSION_COOKIE_SECURE": os.environ.get("SESSION_COOKIE_SECURE", "0") == "1",
        # За Nginx: доверять заголовкам X-Forwarded-* (схема https, адрес клиента).
        "BEHIND_PROXY": os.environ.get("BEHIND_PROXY", "0") == "1",
        "JSON_SORT_KEYS": False,
        # Собранный клиент: в продакшне Flask отдаёт его сам.
        "CLIENT_DIST": Path(os.environ.get("CLIENT_DIST", SERVER_DIR.parent / "client" / "dist")),
        # Время ожидания, с. Значения по умолчанию — из ПКЧ; для демонстрации их можно сократить.
        "RECONNECT_TIMEOUT": _int("RECONNECT_TIMEOUT", 60),
        "NO_SHOW_TIMEOUT": _int("NO_SHOW_TIMEOUT", 300),
        "MAP_CHOICE_TIMEOUT": _int("MAP_CHOICE_TIMEOUT", 30),
        # Сколько живёт вызов на партию, если на него не ответили.
        "CHALLENGE_TTL": _int("CHALLENGE_TTL", 60),
        # Сколько ждать возвращения игрока, закрывшего последнюю вкладку, прежде чем убрать его
        # из очереди подбора и отменить его вызовы (перезагрузка страницы не должна их сбрасывать).
        "OFFLINE_GRACE": _int("OFFLINE_GRACE", 5),
        # Подбор соперника: окно рейтинга ±START, расширяется на STEP каждые INTERVAL секунд.
        "MATCH_WINDOW_START": _int("MATCH_WINDOW_START", 100),
        "MATCH_WINDOW_STEP": _int("MATCH_WINDOW_STEP", 50),
        "MATCH_WINDOW_INTERVAL": _int("MATCH_WINDOW_INTERVAL", 10),
        # Фоновые задачи (тики партий, подбор, турниры). В тестах выключаются.
        "BACKGROUND_TASKS": os.environ.get("BACKGROUND_TASKS", "1") == "1",
    }
