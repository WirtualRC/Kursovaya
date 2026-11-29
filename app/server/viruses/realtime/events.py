"""Обработчики событий Socket.IO (контракт — app/API.md).

Каждое событие клиента получает ответ через ack: `{"ok": true}` или `{"error": "..."}`.
"""

from __future__ import annotations

import logging
from functools import wraps

from flask import request

from ..auth.guards import current_user
from ..errors import AppError, NotFound
from ..extensions import socketio
from ..games.service import game_json, load_game_row

log = logging.getLogger(__name__)


def register_events(rt) -> None:
    """rt — объект Realtime (hub, games, matchmaker, tournaments, challenges)."""

    def event(name: str, guest: bool = False):
        """guest=True — событие доступно и гостю (user_id = None): наблюдение за партией."""
        def decorator(fn):
            @wraps(fn)
            def handler(data=None):
                user_id = rt.hub.user_of(request.sid)
                if user_id is None and not guest:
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

    def game_id(data: dict) -> int:
        try:
            return int(data["id"])
        except (KeyError, TypeError, ValueError) as exc:
            raise AppError("Не указана партия") from exc

    # ---------------------------------------------------------------- соединение

    @socketio.on("connect")
    def connect(_auth=None):
        # Гость тоже подключается — но только чтобы наблюдать за идущими партиями.
        user = current_user()
        rt.hub.add(request.sid, user["id"] if user else None)
        if user is not None:
            rt.matchmaker.resend_status(user["id"])
        return None

    @socketio.on("disconnect")
    def disconnect(*_args):
        user_id, games = rt.hub.remove(request.sid)
        if user_id is None:
            return
        for gid in games:
            rt.games.leave(request.sid, user_id, gid)
            rt.tournaments.leave(request.sid, gid)
        if rt.hub.is_online(user_id):
            return
        if rt.offline_grace <= 0:
            went_offline(user_id)
        else:
            socketio.start_background_task(went_offline_later, user_id)

    def went_offline(user_id: int) -> None:
        """У игрока не осталось соединений: убрать из очереди и отменить его вызовы."""
        if not rt.hub.is_online(user_id):
            rt.matchmaker.leave(user_id)
            rt.challenges.user_offline(user_id)

    def went_offline_later(user_id: int) -> None:
        # Перезагрузка страницы закрывает сокет на мгновение — ждём, не вернётся ли игрок.
        socketio.sleep(rt.offline_grace)
        went_offline(user_id)

    # ---------------------------------------------------------------- очередь

    @event("queue:join")
    def queue_join(user_id: int, data: dict):
        rt.matchmaker.join(user_id, map_id=data.get("map_id"), random_size=data.get("random_size"))

    @event("queue:leave")
    def queue_leave(user_id: int, _data: dict):
        rt.matchmaker.leave(user_id)

    # ---------------------------------------------------------------- партия

    @event("game:join", guest=True)
    def game_join(user_id: int, data: dict):
        gid = game_id(data)
        live = rt.games.get(gid)
        if live is not None:
            rt.games.join(request.sid, user_id, live)
            return
        row = load_game_row(rt.db, gid)
        if row["status"] in ("scheduled", "map_choice"):
            rt.tournaments.join(request.sid, user_id, row)
        else:
            socketio.emit("game:state", game_json(row), to=request.sid)

    @event("game:leave", guest=True)
    def game_leave(user_id: int | None, data: dict):
        gid = game_id(data)
        rt.hub.close_game(request.sid, gid)
        if user_id is not None:
            rt.games.leave(request.sid, user_id, gid)
        rt.tournaments.leave(request.sid, gid)

    @event("game:act")
    def game_act(user_id: int, data: dict):
        cell = data.get("cell")
        if not isinstance(cell, (list, tuple)) or len(cell) != 2:
            raise AppError("Неверная клетка")
        rt.games.act(user_id, game_id(data), cell)

    @event("game:resign")
    def game_resign(user_id: int, data: dict):
        rt.games.resign(user_id, game_id(data))

    @event("game:draw_offer")
    def game_draw_offer(user_id: int, data: dict):
        rt.games.offer_draw(user_id, game_id(data))

    @event("game:draw_answer")
    def game_draw_answer(user_id: int, data: dict):
        rt.games.answer_draw(user_id, game_id(data), bool(data.get("accept")))

    # ---------------------------------------------------------------- выбор карты

    @event("mapchoice:pick")
    def mapchoice_pick(user_id: int, data: dict):
        map_id = data.get("map_id")
        if map_id is not None and not isinstance(map_id, int):
            raise NotFound("Карта не найдена")
        rt.tournaments.pick(user_id, game_id(data), map_id)

    # ---------------------------------------------------------------- вызовы

    @event("challenge:send")
    def challenge_send(user_id: int, data: dict):
        challenge = rt.challenges.send(user_id, data.get("username"), map_id=data.get("map_id"),
                                       random_size=data.get("random_size"))
        return {"challenge": challenge.json()}

    @event("challenge:cancel")
    def challenge_cancel(user_id: int, data: dict):
        rt.challenges.cancel(user_id, data.get("id"))

    @event("challenge:decline")
    def challenge_decline(user_id: int, data: dict):
        rt.challenges.decline(user_id, data.get("id"))

    @event("challenge:accept")
    def challenge_accept(user_id: int, data: dict):
        return {"game_id": rt.challenges.accept(user_id, data.get("id"))}

    @event("challenge:list")
    def challenge_list(user_id: int, _data: dict):
        return rt.challenges.pending(user_id)
