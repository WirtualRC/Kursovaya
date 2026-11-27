"""Общие объекты приложения, доступные всем модулям."""

from flask import current_app
from flask_socketio import SocketIO

from .db import Database

socketio = SocketIO()


def get_db() -> Database:
    return current_app.extensions["db"]
