"""Вызовы: игрок предлагает партию конкретному сопернику (найденному по имени).

Вызов хранится в памяти сервера, как очередь подбора: он живёт CHALLENGE_TTL секунд
или до отмены, отказа, принятия либо ухода одного из игроков с сайта. Принятый вызов
создаёт обычную рейтинговую партию на выбранной карте пула или на случайной карте.
"""

from __future__ import annotations

import itertools
import logging
import random
import threading
import time
from dataclasses import dataclass
from typing import Callable, Optional

from ..auth.service import ACTIVE_GAME_SQL
from ..db import Database
from ..errors import AppError, Conflict, Forbidden, NotFound
from ..game.rules import TIME_CONTROL
from ..maps.service import create_random_map
from .hub import Hub, user_room
from .live import iso
from .manager import GameManager
from .matchmaking import Matchmaker

log = logging.getLogger(__name__)


@dataclass
class Challenge:
    id: int
    sender: dict          # {id, username, rating}
    target: dict
    map: Optional[dict]   # {id, name, size} карты пула или None — случайная карта
    random_size: Optional[int]
    expires: float

    def json(self) -> dict:
        return {"id": self.id, "from": self.sender, "to": self.target, "map": self.map,
                "random_size": self.random_size, "expires_at": iso(self.expires)}

    def involves(self, user_id: int) -> bool:
        return user_id in (self.sender["id"], self.target["id"])


class Challenges:
    def __init__(self, db: Database, hub: Hub, games: GameManager, matchmaker: Matchmaker,
                 ttl: int, now: Callable[[], float] = time.time):
        self.db = db
        self.hub = hub
        self.games = games
        self.matchmaker = matchmaker
        self.ttl = ttl
        self.now = now
        self._ids = itertools.count(1)
        self._challenges: dict[int, Challenge] = {}
        self._lock = threading.Lock()

    # ---------------------------------------------------------------- вызов

    def send(self, sender_id: int, username: str, map_id: Optional[int] = None,
             random_size: Optional[int] = None) -> Challenge:
        if (map_id is None) == (random_size is None):
            raise AppError("Выберите карту или размер случайной карты")
        sender = self._user(sender_id)
        target = self.db.fetch_one("SELECT id, username, rating, blocked FROM users"
                                   " WHERE lower(username) = lower(%s)", ((username or "").strip(),))
        if target is None:
            raise NotFound("Игрок не найден")
        if target["id"] == sender_id:
            raise AppError("Нельзя вызвать самого себя")
        if target["blocked"]:
            raise Conflict("Игрок заблокирован")
        if not self.hub.is_online(target["id"]):
            raise Conflict(f"{target['username']} сейчас не в сети")
        self._ensure_free(sender_id, "У вас есть незавершённая партия")
        self._ensure_free(target["id"], f"{target['username']} сейчас играет")
        game_map = self._map(map_id, random_size)

        with self._lock:
            for c in self._challenges.values():
                if c.sender["id"] == sender_id:
                    raise Conflict("Вы уже отправили вызов — дождитесь ответа или отмените его")
                if c.sender["id"] == target["id"] and c.target["id"] == sender_id:
                    raise Conflict(f"{target['username']} уже вызвал вас — примите его вызов")
            challenge = Challenge(next(self._ids), _ref(sender), _ref(target), game_map,
                                  None if game_map else _int(random_size), self.now() + self.ttl)
            self._challenges[challenge.id] = challenge
        self.hub.emit("challenge:incoming", challenge.json(), to=user_room(target["id"]))
        return challenge

    def cancel(self, user_id: int, challenge_id: int) -> None:
        challenge = self._take(challenge_id, sender_id=user_id)
        self._closed(challenge, "cancelled")

    def decline(self, user_id: int, challenge_id: int) -> None:
        challenge = self._take(challenge_id, target_id=user_id)
        self._closed(challenge, "declined")

    def accept(self, user_id: int, challenge_id: int) -> int:
        """Принять вызов: создаётся партия, обоим приходит match:found. Возвращает id партии."""
        challenge = self._take(challenge_id, target_id=user_id)
        try:
            for uid in (challenge.sender["id"], challenge.target["id"]):
                self._ensure_free(uid, "Один из игроков уже играет другую партию")
                self.matchmaker.leave(uid)
            map_id = challenge.map["id"] if challenge.map else create_random_map(self.db, challenge.random_size)["id"]
            blue, red = random.sample((challenge.sender["id"], challenge.target["id"]), 2)
            live = self.games.create_game(blue, red, map_id)
        except AppError:
            self._closed(challenge, "failed")
            raise
        self._closed(challenge, "accepted", live.id)
        for uid in (blue, red):
            self.hub.emit("match:found", {"game_id": live.id}, to=user_room(uid))
        return live.id

    # ---------------------------------------------------------------- фоновые события

    def tick(self) -> None:
        now = self.now()
        with self._lock:
            expired = [c for c in self._challenges.values() if c.expires <= now]
            for c in expired:
                del self._challenges[c.id]
        for c in expired:
            self._closed(c, "expired")

    def user_offline(self, user_id: int) -> None:
        """Игрок ушёл с сайта (закрыт последний сокет) — его вызовы отменяются."""
        with self._lock:
            gone = [c for c in self._challenges.values() if c.involves(user_id)]
            for c in gone:
                del self._challenges[c.id]
        for c in gone:
            self._closed(c, "offline")

    def pending(self, user_id: int) -> dict:
        with self._lock:
            mine = [c for c in self._challenges.values() if c.involves(user_id)]
        return {"incoming": [c.json() for c in mine if c.target["id"] == user_id],
                "outgoing": [c.json() for c in mine if c.sender["id"] == user_id]}

    # ---------------------------------------------------------------- вспомогательные

    def _take(self, challenge_id, sender_id: int | None = None, target_id: int | None = None) -> Challenge:
        with self._lock:
            challenge = self._challenges.get(_int(challenge_id))
            if challenge is None or challenge.expires <= self.now():
                raise NotFound("Вызов уже не действует")
            if sender_id is not None and challenge.sender["id"] != sender_id:
                raise Forbidden("Это не ваш вызов")
            if target_id is not None and challenge.target["id"] != target_id:
                raise Forbidden("Этот вызов адресован не вам")
            return self._challenges.pop(challenge.id)

    def _closed(self, challenge: Challenge, reason: str, game_id: int | None = None) -> None:
        payload = {"id": challenge.id, "reason": reason, "game_id": game_id}
        for uid in (challenge.sender["id"], challenge.target["id"]):
            self.hub.emit("challenge:closed", payload, to=user_room(uid))

    def _user(self, user_id: int) -> dict:
        user = self.db.fetch_one("SELECT id, username, rating, blocked FROM users WHERE id = %s", (user_id,))
        if user is None or user["blocked"]:
            raise Conflict("Учётная запись заблокирована")
        return user

    def _ensure_free(self, user_id: int, message: str) -> None:
        if self.db.scalar(ACTIVE_GAME_SQL, {"user": user_id}) is not None:
            raise Conflict(message)

    def _map(self, map_id, random_size) -> Optional[dict]:
        if map_id is None:
            if _int(random_size) not in TIME_CONTROL:
                raise AppError("Недопустимый размер поля")
            return None
        row = self.db.fetch_one("SELECT id, name, size FROM maps WHERE id = %s AND kind = 'pool' AND active",
                                (_int(map_id),))
        if row is None:
            raise AppError("Карта недоступна")
        return row


def _ref(user: dict) -> dict:
    return {"id": user["id"], "username": user["username"], "rating": user["rating"]}


def _int(value) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None
