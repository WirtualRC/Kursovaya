"""ВП «Вирусы»: серверное приложение (Flask + Flask-SocketIO)."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from flask import Flask, jsonify, send_from_directory
from flask.json.provider import DefaultJSONProvider
from werkzeug.middleware.proxy_fix import ProxyFix

from .config import load_config
from .db import Database
from .errors import AppError
from .extensions import socketio


class JSONProvider(DefaultJSONProvider):
    """Даты — в ISO 8601, Decimal (очки, прибавка) — числами."""

    @staticmethod
    def default(o):
        if isinstance(o, (datetime, date)):
            return o.isoformat()
        if isinstance(o, Decimal):
            return float(o)
        return DefaultJSONProvider.default(o)


def create_app(overrides: dict | None = None) -> Flask:
    app = Flask(__name__, static_folder=None)
    app.json_provider_class = JSONProvider
    app.json = JSONProvider(app)
    app.config.update(load_config())
    app.config.update(overrides or {})

    if app.config["BEHIND_PROXY"]:
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)

    app.extensions["db"] = Database(app.config["DATABASE_URL"], schema=app.config["DB_SCHEMA"])

    _register_blueprints(app)
    _register_error_handlers(app)
    _register_client(app)

    from .cli import register_commands

    register_commands(app)

    socketio.init_app(app, async_mode="threading", json=app.json)
    from .realtime import init_realtime

    init_realtime(app)

    # Игра против бота crossfish — отдельная возможность, без базы данных (viruses/bot).
    from .bot import init_bot

    init_bot(app)
    return app


def _register_blueprints(app: Flask) -> None:
    from .admin.routes import bp as admin_bp
    from .auth.routes import bp as auth_bp
    from .games.routes import bp as games_bp
    from .home import bp as home_bp
    from .maps.routes import bp as maps_bp
    from .profiles.routes import bp as profiles_bp
    from .tournaments.routes import bp as tournaments_bp

    # home_bp раньше profiles_bp: путь /api/users/search не должен попасть в /api/users/<username>.
    for bp in (auth_bp, home_bp, profiles_bp, games_bp, maps_bp, tournaments_bp, admin_bp):
        app.register_blueprint(bp)


def _register_error_handlers(app: Flask) -> None:
    @app.errorhandler(AppError)
    def app_error(exc: AppError):
        return jsonify(error=exc.message), exc.status

    @app.errorhandler(404)
    def not_found(_exc):
        return jsonify(error="Не найдено"), 404

    @app.errorhandler(405)
    def method_not_allowed(_exc):
        return jsonify(error="Метод не поддерживается"), 405


def _register_client(app: Flask) -> None:
    """Собранный клиент (app/client/dist): статика и index.html для всех путей SPA."""
    dist = app.config["CLIENT_DIST"]

    @app.get("/", defaults={"path": ""})
    @app.get("/<path:path>")
    def client(path: str):
        if path.startswith("api/"):
            return jsonify(error="Не найдено"), 404
        if path and (dist / path).is_file():
            return send_from_directory(dist, path)
        if (dist / "index.html").is_file():
            return send_from_directory(dist, "index.html")
        return "Клиент не собран: выполните npm run build в app/client", 404
