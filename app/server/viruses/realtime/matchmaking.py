"""Подбор соперника.

Игроки в очереди группируются по карте пула или по режиму случайной карты с размером поля.
Каждую секунду для игроков (начиная с дольше всех ждущего) ищется соперник из той же группы
с наименьшей разностью рейтингов в пределах окна ожидающего: окно начинается с ±100
и расширяется на 50 каждые 10 секунд ожидания.
"""

from __future__ import annotations

import logging
import random
import threading
import time
from dataclasses import dataclass
from typing import Callable, Optional

from ..auth.service import ACTIVE_GAME_SQL
from ..db import Database
from ..errors import AppError, Conflict
from ..game.rules import TIME_CONTROL
from ..maps.service import create_random_map
from .hub import Hub, user_room
from .manager import GameManager

log = logging.getLogger(__name__)


@dataclass
class Ticket:
    user_id: int
    rating: int
    map_id: Optional[int]
    random_size: Optional[int]
    since: float

    @property
    def group(self) -> tuple:
        return ("map", self.map_id) if self.map_id is not None else ("random", self.random_size)


class Matchmaker:
    def __init__(self, db: Database, hub: Hub, games: GameManager, window_start: int, window_step: int,
                 window_interval: int, now: Callable[[], float] = time.time):
        self.db = db
        self.hub = hub
        self.games = games
        self.window_start = window_start
        self.window_step = window_step
        self.window_interval = window_interval
        self.now = now
        self._tickets: dict[int, Ticket] = {}
        self._lock = threading.Lock()

    # ---------------------------------------------------------------- очередь

    def join(self, user_id: int, map_id: Optional[int] = None, random_size: Optional[int] = None) -> Ticket:
        if (map_id is None) == (random_size is None):
            raise AppError("Выберите карту или размер случайной карты")
        user = self.db.fetch_one("SELECT rating, blocked FROM users WHERE id = %s", (user_id,))
        if user is None or user["blocked"]:
            raise Conflict("Учётная запись заблокирована")
        if self.db.scalar(ACTIVE_GAME_SQL, {"user": user_id}) is not None:
            raise Conflict("У вас есть незавершённая партия")
        if map_id is not None:
            ok = self.db.scalar("SELECT EXISTS (SELECT 1 FROM maps WHERE id = %s AND kind = 'pool' AND active)",
                                (map_id,))
            if not ok:
                raise AppError("Карта недоступна")
        elif random_size not in TIME_CONTROL:
            raise AppError("Недопустимый размер поля")

        ticket = Ticket(user_id, user["rating"], map_id, random_size, self.now())
        with self._lock:
            if user_id in self._tickets:
                raise Conflict("Вы уже ищете соперника")
            self._tickets[user_id] = ticket
        self._emit_status(ticket)
        return ticket

    def leave(self, user_id: int) -> bool:
        with self._lock:
            removed = self._tickets.pop(user_id, None) is not None
        if removed:
            self.hub.emit("queue:status", {"in_queue": False}, to=user_room(user_id))
        return removed

    def window(self, ticket: Ticket) -> int:
        waited = self.now() - ticket.since
        return self.window_start + self.window_step * int(waited // self.window_interval)

    # ---------------------------------------------------------------- подбор

    def tick(self) -> None:
        with self._lock:
            pairs = self._find_pairs()
            for a, b in pairs:
                del self._tickets[a.user_id], self._tickets[b.user_id]
            waiting = list(self._tickets.values())

        for a, b in pairs:
            self._start_game(a, b)
        for ticket in waiting:
            self._emit_status(ticket)

    def _find_pairs(self) -> list[tuple[Ticket, Ticket]]:
        groups: dict[tuple, list[Ticket]] = {}
        for ticket in sorted(self._tickets.values(), key=lambda t: t.since):
            groups.setdefault(ticket.group, []).append(ticket)

        pairs = []
        for queue in groups.values():
            matched: set[int] = set()
            for a in queue:
                if a.user_id in matched:
                    continue
                window = self.window(a)
                candidates = [b for b in queue
                              if b.user_id != a.user_id and b.user_id not in matched
                              and abs(a.rating - b.rating) <= window]
                if candidates:
                    b = min(candidates, key=lambda t: (abs(a.rating - t.rating), t.since))
                    matched.update((a.user_id, b.user_id))
                    pairs.append((a, b))
        return pairs

    def _start_game(self, a: Ticket, b: Ticket) -> None:
        """Создать партию: цвета — случайно, случайная карта генерируется сейчас и сохраняется."""
        blue, red = random.sample((a, b), 2)
        try:
            map_id = a.map_id
            if map_id is None:
                map_id = create_random_map(self.db, a.random_size)["id"]
            live = self.games.create_game(blue.user_id, red.user_id, map_id)
        except Exception:
            log.exception("Не удалось создать партию для %s и %s", a.user_id, b.user_id)
            for t in (a, b):
                self.hub.emit("queue:status", {"in_queue": False, "error": "Не удалось создать партию"},
                              to=user_room(t.user_id))
            return
        for t in (a, b):
            self.hub.emit("match:found", {"game_id": live.id}, to=user_room(t.user_id))

    def _emit_status(self, ticket: Ticket) -> None:
        self.hub.emit("queue:status", {
            "in_queue": True,
            "map_id": ticket.map_id,
            "random_size": ticket.random_size,
            "waiting": int(self.now() - ticket.since),
            "window": self.window(ticket),
        }, to=user_room(ticket.user_id))

    def resend_status(self, user_id: int) -> None:
        """Повторить состояние очереди (новый сокет пользователя должен знать, что поиск идёт)."""
        with self._lock:
            ticket = self._tickets.get(user_id)
        if ticket is not None:
            self._emit_status(ticket)

    def is_queued(self, user_id: int) -> bool:
        with self._lock:
            return user_id in self._tickets
