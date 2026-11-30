"""Партии против бота crossfish. Живут только в памяти сервера: база данных не используется,
рейтинг не меняется, после перезапуска сервера партии пропадают.

Сообщения клиенту повторяют по форме обычные game:* (state / update / legal / over),
поэтому экран партии на клиенте тот же.
"""

from __future__ import annotations

import itertools
import logging
import random
import threading
import time
from dataclasses import dataclass, field
from typing import Callable, Optional

from ..errors import AppError, Conflict, Forbidden, NotFound
from ..game.mapgen import generate_layout
from ..game.rules import BLUE, COLORS, RED, SIZES, TIME_CONTROL, Action, Game, IllegalAction, Layout, opponent
from . import engine as eng

log = logging.getLogger(__name__)

BOT_NAME = "Crossfish"
# Ход бота не быстрее этого, чтобы три действия серии было видно по очереди.
MIN_ACTION_SECONDS = 0.45
# Сколько хранить завершённую партию (её можно досмотреть после перезагрузки страницы).
KEEP_FINISHED_SECONDS = 15 * 60


def room(game_id: int) -> str:
    return f"bot:{game_id}"


def action_json(a: Action) -> dict:
    return {"n": a.number, "series": a.series, "color": a.color, "cell": list(a.cell),
            "kind": a.kind, "clock": a.clock}


@dataclass
class BotGame:
    id: int
    user_id: int
    you: str  # цвет человека
    level: str
    layout: dict
    game: Game
    engine: "eng.Engine"
    started_at: float
    lock: threading.RLock = field(default_factory=threading.RLock)
    thinking: bool = False
    finished_at: Optional[float] = None
    # Последняя оценка бота: вероятность победы синих и глубина поиска.
    win_prob: Optional[float] = None
    depth: Optional[int] = None

    @property
    def bot_color(self) -> str:
        return opponent(self.you)

    def bot_json(self) -> dict:
        return {"level": self.level, "level_name": eng.LEVELS[self.level][0], "eval": self.engine.eval_kind,
                "thinking": self.thinking, "blue_win_prob": self.win_prob, "depth": self.depth}

    def clocks_json(self) -> dict:
        return {c: {"left": round(self.game.time_left(c), 2), "running": self.game.clock_running(c)} for c in COLORS}

    def result_json(self) -> Optional[dict]:
        r = self.game.result
        return None if r is None else {"winner": r.winner, "reason": r.reason}

    def player(self, color: str) -> dict:
        if color == self.you:
            return {"id": self.user_id, "username": None, "rating": None}  # имя подставляет клиент
        return {"id": None, "username": BOT_NAME, "rating": None, "bot": True}

    def state(self) -> dict:
        """GameView (как у обычной партии) с полем bot."""
        size = self.layout["size"]
        initial, increment = TIME_CONTROL[size]
        return {
            "id": self.id,
            "status": "finished" if self.game.over else "in_progress",
            "blue": self.player(BLUE),
            "red": self.player(RED),
            "map": {"id": None, "name": None, "size": size, "kind": "random", "layout": self.layout,
                    "initial_time": initial, "increment": increment, "author_id": None},
            "initial_time": initial,
            "increment": increment,
            "actions": [action_json(a) for a in self.game.history],
            "result": self.result_json(),
            "rating_changes": None,
            "tournament": None,
            "turn": self.game.turn,
            "series": self.game.series,
            "actions_left": self.game.actions_left,
            "clocks": self.clocks_json(),
            "you": self.you,
            "connection": None,
            "draw_offer": None,
            "bot": self.bot_json(),
        }

    def update_json(self, a: Action) -> dict:
        return {"id": self.id, "action": action_json(a), "turn": self.game.turn, "series": self.game.series,
                "actions_left": self.game.actions_left, "clocks": self.clocks_json(), "bot": self.bot_json()}


class BotGames:
    """Реестр партий против бота. emit(event, data, to) — отправка в комнату Socket.IO."""

    def __init__(self, emit: Callable[[str, dict, str], None],
                 start_task: Callable[..., object] | None = None, now: Callable[[], float] = time.monotonic):
        self.emit = emit
        # Фоновые задачи: в сервере — socketio.start_background_task, в тестах — обычный поток.
        self.start_task = start_task or (lambda fn, *a: threading.Thread(target=fn, args=a, daemon=True).start())
        self.now = now
        self._games: dict[int, BotGame] = {}
        self._ids = itertools.count(1)
        self._lock = threading.Lock()
        self._ticker = False

    # ---------------------------------------------------------------- реестр

    def status(self) -> dict:
        return {"available": eng.available(), "nnue": eng.nnue_available(),
                "levels": [{"id": k, "name": v[0], "ms": v[1]} for k, v in eng.LEVELS.items()],
                "sizes": SIZES}

    def create(self, user_id: int, size, level: str, color: str, use_net: bool = True) -> BotGame:
        if not eng.available():
            raise AppError("Бот недоступен: движок crossfish не установлен на сервере")
        try:
            size = int(size)
        except (TypeError, ValueError) as exc:
            raise AppError("Недопустимый размер поля") from exc
        if size not in SIZES:
            raise AppError("Недопустимый размер поля")
        if level not in eng.LEVELS:
            raise AppError("Неизвестный уровень бота")
        if color == "random":
            color = random.choice(COLORS)
        if color not in COLORS:
            raise AppError("Неверный цвет")

        # У игрока одна партия с ботом: начатая раньше засчитывается как сдача.
        for old in self._user_games(user_id):
            with old.lock:
                if not old.game.over:
                    old.game.resign(old.you)
                    self._finish(old)

        layout = generate_layout(size)
        layout_obj = Layout.from_dict(layout)
        initial, increment = TIME_CONTROL[size]
        bg = BotGame(id=next(self._ids), user_id=user_id, you=color, level=level, layout=layout,
                     game=Game(layout_obj, initial, increment, now=self.now),
                     engine=eng.Engine(layout_obj, use_net), started_at=self.now())
        with self._lock:
            self._games[bg.id] = bg
            start_ticker = not self._ticker
            self._ticker = True
        if start_ticker:
            self.start_task(self._tick_loop)
        with bg.lock:
            self._kick(bg)
        return bg

    def _user_games(self, user_id: int) -> list[BotGame]:
        with self._lock:
            return [g for g in self._games.values() if g.user_id == user_id]

    def _own(self, user_id: int, game_id) -> BotGame:
        try:
            game_id = int(game_id)
        except (TypeError, ValueError) as exc:
            raise AppError("Не указана партия") from exc
        with self._lock:
            bg = self._games.get(game_id)
        if bg is None:
            raise NotFound("Партия с ботом не найдена: возможно, сервер перезапускался")
        if bg.user_id != user_id:
            raise Forbidden("Это не ваша партия")
        return bg

    def get(self, user_id: int, game_id) -> BotGame:
        return self._own(user_id, game_id)

    def active_game(self, user_id: int) -> Optional[int]:
        for bg in self._user_games(user_id):
            if not bg.game.over:
                return bg.id
        return None

    # ---------------------------------------------------------------- действия человека

    def act(self, user_id: int, game_id, cell) -> None:
        bg = self._own(user_id, game_id)
        try:
            cell = (int(cell[0]), int(cell[1]))
        except (TypeError, ValueError, IndexError) as exc:
            raise AppError("Неверная клетка") from exc
        with bg.lock:
            if bg.game.over:
                raise Conflict("Партия завершена")
            if bg.game.check_timeout():
                self._finish(bg)
                raise Conflict("Время истекло")
            if bg.game.turn != bg.you:
                raise Conflict("Сейчас ходит бот")
            try:
                action = bg.game.act(cell)
            except IllegalAction as exc:
                raise Conflict("Сюда действовать нельзя") from exc
            self._after_action(bg, action)

    def resign(self, user_id: int, game_id) -> None:
        bg = self._own(user_id, game_id)
        with bg.lock:
            if bg.game.over:
                raise Conflict("Партия завершена")
            bg.game.resign(bg.you)
            self._finish(bg)

    def offer_draw(self, user_id: int, game_id) -> bool:
        """Бот соглашается на ничью, если не считает, что стоит лучше. Возвращает ответ бота."""
        bg = self._own(user_id, game_id)
        with bg.lock:
            if bg.game.over:
                raise Conflict("Партия завершена")
            if bg.win_prob is None:
                return False
            bot_prob = bg.win_prob if bg.bot_color == BLUE else 1 - bg.win_prob
            if bot_prob > 0.5:
                return False
            bg.game.agree_draw()
            self._finish(bg)
            return True

    # ---------------------------------------------------------------- ход бота

    def _after_action(self, bg: BotGame, action: Action) -> None:
        """Под замком партии: разослать действие, проверить конец, разбудить бота."""
        if bg.game.over:
            self.emit("bot:update", bg.update_json(action), room(bg.id))
            self._finish(bg)
            return
        self.emit("bot:update", bg.update_json(action), room(bg.id))
        if bg.game.turn == bg.you:
            self.emit("bot:legal", {"id": bg.id, "cells": sorted(list(c) for c in bg.game.legal_cells())}, room(bg.id))
        self._kick(bg)

    def _kick(self, bg: BotGame) -> None:
        """Под замком партии: запустить поток бота, если его очередь и он ещё не думает."""
        if not bg.thinking and not bg.game.over and bg.game.turn == bg.bot_color:
            bg.thinking = True
            self.start_task(self._bot_loop, bg)

    def _budget_ms(self, bg: BotGame) -> int:
        ms = eng.LEVELS[bg.level][1]
        left = bg.game.time_left(bg.bot_color)
        return max(30, min(ms, int(left * 1000 / 40)))

    def _bot_loop(self, bg: BotGame) -> None:
        """Бот делает действия, пока у него серия. Поиск идёт без замка партии.
        Флаг thinking снимается только здесь, при выходе из цикла."""
        try:
            while True:
                with bg.lock:
                    if bg.game.check_timeout():
                        self._finish(bg)
                    if bg.game.over or bg.game.turn != bg.bot_color:
                        bg.thinking = False
                        return
                    made = len(bg.game.history)
                    budget = self._budget_ms(bg)
                    pos, turn = bg.engine.position(bg.game), bg.game.turn
                started = time.monotonic()
                thought = bg.engine.think(pos, turn, budget)
                pause = MIN_ACTION_SECONDS - (time.monotonic() - started)
                if pause > 0:
                    time.sleep(pause)
                with bg.lock:
                    if bg.game.over or len(bg.game.history) != made or thought.move is None:
                        bg.thinking = False
                        return
                    bg.win_prob, bg.depth = thought.blue_win_prob, thought.depth
                    try:
                        action = bg.game.act(thought.move)
                    except IllegalAction:  # например, у бота кончилось время
                        bg.thinking = False
                        if bg.game.over:
                            self._finish(bg)
                        return
                    if bg.game.over or bg.game.turn != bg.bot_color:
                        bg.thinking = False  # серия бота окончена
                        self._after_action(bg, action)
                        return
                    self._after_action(bg, action)
        except Exception:
            log.exception("Ошибка бота в партии %s", bg.id)
            with bg.lock:
                bg.thinking = False

    # ---------------------------------------------------------------- часы и завершение

    def _finish(self, bg: BotGame) -> None:
        """Под замком партии: партия окончена — сообщить клиенту (один раз)."""
        if bg.finished_at is not None:
            return
        bg.finished_at = self.now()
        self.emit("bot:over", {"id": bg.id, "result": bg.result_json(), "clocks": bg.clocks_json(),
                               "bot": bg.bot_json()}, room(bg.id))

    def tick(self) -> None:
        """Раз в секунду: время на часах и уборка давно завершённых партий."""
        with self._lock:
            games = list(self._games.values())
        for bg in games:
            with bg.lock:
                if not bg.game.over and bg.game.check_timeout():
                    self._finish(bg)
                if bg.finished_at is not None and self.now() - bg.finished_at > KEEP_FINISHED_SECONDS:
                    with self._lock:
                        self._games.pop(bg.id, None)

    def _tick_loop(self) -> None:
        while True:
            time.sleep(1)
            try:
                self.tick()
            except Exception:
                log.exception("Ошибка проверки партий с ботом")
