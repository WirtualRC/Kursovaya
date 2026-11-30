"""Игра против бота crossfish (вне основной системы): события Socket.IO bot:*.

Партии с ботом не попадают в базу данных и рейтинг. Пользователь сокета берётся
из Hub (он запомнен при подключении), поэтому события бота к базе не обращаются.
"""

from __future__ import annotations

import logging
from functools import wraps

from flask import Flask, request

from ..errors import AppError
from ..extensions import socketio
from .manager import BotGames, room

log = logging.getLogger(__name__)


def init_bot(app: Flask) -> BotGames:
    def hub():  # берём при каждом событии: тесты пересоздают объекты реального времени
        return app.extensions["realtime"].hub

    bots = BotGames(emit=lambda event, data, to: socketio.emit(event, data, to=to),
                    start_task=socketio.start_background_task)
    app.extensions["bots"] = bots

    def event(name: str):
        def decorator(fn):
            @wraps(fn)
            def handler(data=None):
                user_id = hub().user_of(request.sid)
                if user_id is None:
                    return {"error": "Войдите в систему"}
                try:
                    return {"ok": True, **(fn(user_id, data if isinstance(data, dict) else {}) or {})}
                except AppError as exc:
                    return {"error": exc.message}
                except Exception:
                    log.exception("Ошибка обработки события %s", name)
                    return {"error": "Внутренняя ошибка сервера"}

            socketio.on_event(name, handler)
            return fn

        return decorator

    @event("bot:status")
    def status(user_id: int, _data: dict):
        return {**bots.status(), "active_game": bots.active_game(user_id)}

    @event("bot:new")
    def new(user_id: int, data: dict):
        bg = bots.create(user_id, data.get("size"), data.get("level", "medium"), data.get("color", "blue"),
                         use_net=data.get("eval", "nnue") != "hce")
        return {"id": bg.id}

    @event("bot:join")
    def join(user_id: int, data: dict):
        bg = bots.get(user_id, data.get("id"))
        hub().enter(request.sid, room(bg.id))
        with bg.lock:
            socketio.emit("bot:state", bg.state(), to=request.sid)
            if not bg.game.over and bg.game.turn == bg.you:
                socketio.emit("bot:legal", {"id": bg.id, "cells": sorted(list(c) for c in bg.game.legal_cells())},
                              to=request.sid)

    @event("bot:leave")
    def leave(_user_id: int, data: dict):
        try:
            socketio.server.leave_room(request.sid, room(int(data.get("id"))), namespace="/")
        except (TypeError, ValueError):
            pass

    @event("bot:act")
    def act(user_id: int, data: dict):
        cell = data.get("cell")
        if not isinstance(cell, (list, tuple)) or len(cell) != 2:
            raise AppError("Неверная клетка")
        bots.act(user_id, data.get("id"), cell)

    @event("bot:resign")
    def resign(user_id: int, data: dict):
        bots.resign(user_id, data.get("id"))

    @event("bot:draw")
    def draw(user_id: int, data: dict):
        return {"accepted": bots.offer_draw(user_id, data.get("id"))}

    return bots
