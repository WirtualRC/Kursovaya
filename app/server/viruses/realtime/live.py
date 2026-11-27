"""Идущая партия в памяти сервера: правила и часы (game.rules.Game), игроки,
предложение ничьей и соединения игроков.

Объект не обращается к базе и сети: это делает GameManager. Все методы
вызываются под замком партии (`lock`).
"""

from __future__ import annotations

import threading
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Callable, Optional

from ..game.record import RecordEntry, parse_record
from ..game.rules import BLUE, COLORS, RED, Action, Game, Layout, opponent
from ..games.service import actions_json, game_json

# Результат партии в терминах базы данных.
DB_RESULT = {BLUE: "blue", RED: "red", None: "draw"}


def iso(timestamp: Optional[float]) -> Optional[str]:
    if timestamp is None:
        return None
    return datetime.fromtimestamp(timestamp, timezone.utc).isoformat()


@dataclass
class LiveGame:
    """Идущая партия. `row` — строка партии из games.service.load_game_row."""

    row: dict
    game: Game
    now: Callable[[], float]
    reconnect_timeout: float
    lock: threading.RLock = field(default_factory=threading.RLock)
    draw_offer: Optional[str] = None
    # Сокеты игроков, открывших партию, и момент технического поражения для отключившихся.
    sockets: dict[str, set[str]] = field(default_factory=lambda: {BLUE: set(), RED: set()})
    deadlines: dict[str, Optional[float]] = field(default_factory=dict)

    @classmethod
    def from_row(cls, row: dict, now: Callable[[], float], reconnect_timeout: float) -> "LiveGame":
        """Создать или восстановить партию по строке из базы (после перезапуска — по записи)."""
        layout = Layout.from_dict(row["map_layout"])
        entries: list[RecordEntry] = parse_record(row["record"])
        game = Game.restore(layout, row["initial_time"], float(row["increment"]), entries, now=now)
        live = cls(row=row, game=game, now=now, reconnect_timeout=reconnect_timeout)
        # Пока игрок не открыл партию, он считается отключившимся.
        deadline = now() + reconnect_timeout
        live.deadlines = {BLUE: deadline, RED: deadline}
        return live

    # -- игроки

    @property
    def id(self) -> int:
        return self.row["id"]

    def player_ids(self) -> dict[str, int]:
        return {BLUE: self.row["blue_id"], RED: self.row["red_id"]}

    def color_of(self, user_id: int) -> Optional[str]:
        for color, uid in self.player_ids().items():
            if uid == user_id:
                return color
        return None

    # -- соединения

    def connect(self, color: str, sid: str) -> bool:
        """Сокет игрока открыл партию. True — игрок вернулся (был отключён)."""
        returned = not self.sockets[color]
        self.sockets[color].add(sid)
        self.deadlines[color] = None
        return returned

    def disconnect(self, color: str, sid: str) -> bool:
        """Сокет игрока ушёл. True — у игрока не осталось соединений, пошёл отсчёт."""
        self.sockets[color].discard(sid)
        if self.sockets[color] or self.game.over:
            return False
        self.deadlines[color] = self.now() + self.reconnect_timeout
        return True

    def expired_player(self) -> Optional[str]:
        """Игрок, не вернувшийся вовремя (из двух — тот, чей срок истёк раньше)."""
        now = self.now()
        expired = [(d, c) for c, d in self.deadlines.items() if d is not None and d <= now]
        return min(expired)[1] if expired else None

    def connection_json(self) -> dict:
        return {c: {"connected": bool(self.sockets[c]), "deadline": iso(self.deadlines.get(c))} for c in COLORS}

    # -- состояние для клиента

    def clocks_json(self) -> dict:
        return {c: {"left": round(self.game.time_left(c), 2), "running": self.game.clock_running(c)}
                for c in COLORS}

    def result_json(self) -> Optional[dict]:
        result = self.game.result
        return None if result is None else {"winner": result.winner, "reason": result.reason}

    def state(self, you: Optional[str]) -> dict:
        """GameView с live-полями (app/API.md)."""
        view = game_json(self.row)
        view.update({
            "status": "finished" if self.game.over else "in_progress",
            "actions": actions_json(self.row["record"]),
            "result": self.result_json(),
            "turn": self.game.turn,
            "series": self.game.series,
            "actions_left": self.game.actions_left,
            "clocks": self.clocks_json(),
            "you": you,
            "connection": self.connection_json(),
            "draw_offer": self.draw_offer,
        })
        return view

    def update_json(self, action: Action) -> dict:
        return {
            "id": self.id,
            "action": {"n": action.number, "series": action.series, "color": action.color,
                       "cell": list(action.cell), "kind": action.kind, "clock": action.clock},
            "turn": self.game.turn,
            "series": self.game.series,
            "actions_left": self.game.actions_left,
            "clocks": self.clocks_json(),
        }

    def legal_json(self) -> dict:
        return {"id": self.id, "cells": sorted([list(c) for c in self.game.legal_cells()])}

    @staticmethod
    def opponent(color: str) -> str:
        return opponent(color)
