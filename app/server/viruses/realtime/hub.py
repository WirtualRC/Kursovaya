"""Соединения Socket.IO: какой пользователь за каким сокетом и какие партии открыты в сокете.

Комнаты: `user:<id>` — все сокеты пользователя, `game:<id>` — все, кто открыл партию
(игроки и наблюдатели), `game:<id>:<color>` — сокеты игрока этого цвета.
"""

from __future__ import annotations

import threading
from collections import defaultdict

from flask_socketio import SocketIO


def user_room(user_id: int) -> str:
    return f"user:{user_id}"


def game_room(game_id: int) -> str:
    return f"game:{game_id}"


def color_room(game_id: int, color: str) -> str:
    return f"game:{game_id}:{color}"


class Hub:
    def __init__(self, socketio: SocketIO):
        self.socketio = socketio
        self._lock = threading.Lock()
        self._user_by_sid: dict[str, int] = {}
        self._games_by_sid: dict[str, set[int]] = defaultdict(set)

    # -- сокеты

    def add(self, sid: str, user_id: int | None) -> None:
        """Новый сокет; user_id — None у гостя (он может только наблюдать за партиями)."""
        with self._lock:
            self._user_by_sid[sid] = user_id
        if user_id is not None:
            self.enter(sid, user_room(user_id))

    def remove(self, sid: str) -> tuple[int | None, set[int]]:
        """Сокет закрыт: вернуть его пользователя и открытые в нём партии."""
        with self._lock:
            return self._user_by_sid.pop(sid, None), self._games_by_sid.pop(sid, set())

    def user_of(self, sid: str) -> int | None:
        with self._lock:
            return self._user_by_sid.get(sid)

    def is_online(self, user_id: int) -> bool:
        with self._lock:
            return user_id in self._user_by_sid.values()

    def online_users(self) -> set[int]:
        with self._lock:
            return {uid for uid in self._user_by_sid.values() if uid is not None}

    def online_count(self) -> int:
        return len(self.online_users())

    # -- партии в сокете

    def open_game(self, sid: str, game_id: int, color: str | None) -> None:
        with self._lock:
            self._games_by_sid[sid].add(game_id)
        self.enter(sid, game_room(game_id))
        if color:
            self.enter(sid, color_room(game_id, color))

    def close_game(self, sid: str, game_id: int) -> None:
        with self._lock:
            self._games_by_sid[sid].discard(game_id)
        for room in (game_room(game_id), color_room(game_id, "blue"), color_room(game_id, "red")):
            self.socketio.server.leave_room(sid, room, namespace="/")

    # -- отправка

    def enter(self, sid: str, room: str) -> None:
        self.socketio.server.enter_room(sid, room, namespace="/")

    def emit(self, event: str, data, to: str) -> None:
        self.socketio.emit(event, data, to=to)
