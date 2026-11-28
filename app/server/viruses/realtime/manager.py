"""Игровой модуль: реестр идущих партий, действия игроков, часы и обрывы соединения.

Состояние идущей партии авторитетно на сервере и хранится в памяти. Каждое действие
сразу дописывается в запись партии в базе, поэтому после перезапуска сервера
идущие партии восстанавливаются (`load_active`).
"""

from __future__ import annotations

import logging
import threading
import time
from typing import Callable, Optional

from ..db import Database
from ..errors import AppError, Conflict, Forbidden, NotFound
from ..game.record import append as append_record
from ..game.record import format_action
from ..game.rules import IllegalAction
from ..games.service import load_game_row
from .hub import Hub, color_room, game_room, user_room
from .live import DB_RESULT, LiveGame

log = logging.getLogger(__name__)


class GameManager:
    def __init__(self, db: Database, hub: Hub, reconnect_timeout: float,
                 now: Callable[[], float] = time.time):
        self.db = db
        self.hub = hub
        self.reconnect_timeout = reconnect_timeout
        self.now = now
        self._games: dict[int, LiveGame] = {}
        self._lock = threading.Lock()

    # ---------------------------------------------------------------- реестр

    def load_active(self) -> None:
        """Восстановить все идущие партии из базы (при запуске сервера)."""
        ids = [r["id"] for r in self.db.fetch_all("SELECT id FROM games WHERE status = 'in_progress'")]
        for game_id in ids:
            self.get(game_id)

    def get(self, game_id: int) -> Optional[LiveGame]:
        """Идущая партия; если её нет в памяти, но в базе она идёт — восстанавливается."""
        with self._lock:
            live = self._games.get(game_id)
        if live is not None:
            return live
        row = self.db.fetch_one("SELECT status FROM games WHERE id = %s", (game_id,))
        if row is None or row["status"] != "in_progress":
            return None
        return self.start(game_id)

    def start(self, game_id: int) -> LiveGame:
        """Поместить в память партию, которая в базе уже в статусе «идёт»."""
        live = LiveGame.from_row(load_game_row(self.db, game_id), self.now, self.reconnect_timeout)
        with self._lock:
            live = self._games.setdefault(game_id, live)
        self._emit_active_game(live, live.id)
        if live.game.over:  # партия закончилась по положению ещё до сбоя
            with live.lock:
                self._finish(live)
        return live

    def live_games(self) -> list[LiveGame]:
        with self._lock:
            return list(self._games.values())

    def create_game(self, blue_id: int, red_id: int, map_id: int) -> LiveGame:
        """Обычная партия после подбора соперника."""
        game_id = self.db.scalar("SELECT create_game(%s, %s, %s)", (blue_id, red_id, map_id))
        return self.start(game_id)

    # ---------------------------------------------------------------- соединения

    def join(self, sid: str, user_id: int, live: LiveGame) -> None:
        """Сокет открыл партию: игрок (в том числе вернувшийся после обрыва) или наблюдатель."""
        with live.lock:
            color = live.color_of(user_id)
            self.hub.open_game(sid, live.id, color)
            returned = color is not None and live.connect(color, sid)
            self.hub.emit("game:state", live.state(color), to=sid)
            if color == live.game.turn and not live.game.over:
                self.hub.emit("game:legal", live.legal_json(), to=sid)
            if returned:
                self._emit_connection(live, color)

    def leave(self, sid: str, user_id: int, game_id: int) -> None:
        with self._lock:
            live = self._games.get(game_id)
        if live is None:
            return
        with live.lock:
            color = live.color_of(user_id)
            if color is not None and live.disconnect(color, sid):
                self._emit_connection(live, color)

    def _emit_connection(self, live: LiveGame, color: str) -> None:
        info = live.connection_json()[color]
        self.hub.emit("game:connection", {"id": live.id, "color": color, **info}, to=game_room(live.id))

    # ---------------------------------------------------------------- действия игроков

    def _player_game(self, user_id: int, game_id: int) -> tuple[LiveGame, str]:
        live = self.get(game_id)
        if live is None:
            raise NotFound("Партия не идёт")
        color = live.color_of(user_id)
        if color is None:
            raise Forbidden("Вы не участвуете в этой партии")
        return live, color

    def act(self, user_id: int, game_id: int, cell) -> None:
        live, color = self._player_game(user_id, game_id)
        try:
            cell = (int(cell[0]), int(cell[1]))
        except (TypeError, ValueError, IndexError) as exc:
            raise AppError("Неверная клетка") from exc

        with live.lock:
            if live.game.over:
                raise Conflict("Партия завершена")
            if live.game.check_timeout():
                self._finish(live)
                raise Conflict("Время истекло")
            if live.game.turn != color:
                raise Conflict("Сейчас не ваша очередь")
            try:
                action = live.game.act(cell)
            except IllegalAction as exc:
                raise Conflict("Сюда действовать нельзя") from exc

            token = format_action(action)
            live.row["record"] = append_record(live.row["record"], action)
            # Действие в ответ на предложение ничьей — отказ от него.
            declined = live.draw_offer == live.opponent(color)
            if declined:
                live.draw_offer = None
            if live.game.over:
                self._finish(live, token)
                return
            self.db.execute(
                "UPDATE games SET record = CASE WHEN record = '' THEN %(t)s ELSE record || ' ' || %(t)s END"
                " WHERE id = %(id)s", {"t": token, "id": live.id})
            self.hub.emit("game:update", live.update_json(action), to=game_room(live.id))
            self.hub.emit("game:legal", live.legal_json(), to=color_room(live.id, live.game.turn))
            if declined:
                self.hub.emit("game:draw_declined", {"id": live.id, "by": color}, to=game_room(live.id))

    def resign(self, user_id: int, game_id: int) -> None:
        live, color = self._player_game(user_id, game_id)
        with live.lock:
            if live.game.over:
                raise Conflict("Партия завершена")
            live.game.resign(color)
            self._finish(live)

    def offer_draw(self, user_id: int, game_id: int) -> None:
        live, color = self._player_game(user_id, game_id)
        with live.lock:
            if live.game.over:
                raise Conflict("Партия завершена")
            if live.draw_offer == live.opponent(color):  # встречное предложение — согласие
                live.game.agree_draw()
                self._finish(live)
                return
            if live.draw_offer == color:
                raise Conflict("Вы уже предложили ничью")
            live.draw_offer = color
            self.hub.emit("game:draw_offered", {"id": live.id, "by": color}, to=game_room(live.id))

    def answer_draw(self, user_id: int, game_id: int, accept: bool) -> None:
        live, color = self._player_game(user_id, game_id)
        with live.lock:
            if live.game.over:
                raise Conflict("Партия завершена")
            if live.draw_offer != live.opponent(color):
                raise Conflict("Соперник не предлагал ничью")
            if accept:
                live.game.agree_draw()
                self._finish(live)
            else:
                live.draw_offer = None
                self.hub.emit("game:draw_declined", {"id": live.id, "by": color}, to=game_room(live.id))

    # ---------------------------------------------------------------- фоновая проверка

    def tick(self) -> None:
        """Раз в секунду: истечение времени и истечение срока возвращения после обрыва."""
        for live in self.live_games():
            try:
                with live.lock:
                    if live.game.over:
                        continue
                    if live.game.check_timeout():
                        self._finish(live)
                        continue
                    color = live.expired_player()
                    if color is not None:
                        live.game.forfeit(color)
                        self._finish(live)
            except Exception:  # одна сбойная партия не должна останавливать проверку остальных
                log.exception("Ошибка фоновой проверки партии %s", live.id)

    # ---------------------------------------------------------------- завершение

    def _finish(self, live: LiveGame, last_token: str | None = None) -> None:
        """Записать результат и пересчитать рейтинг в одной транзакции (вызывается под замком партии)."""
        result = live.game.result
        try:
            with self.db.transaction() as tx:
                if last_token is not None:
                    tx.execute(
                        "UPDATE games SET record = CASE WHEN record = '' THEN %(t)s"
                        " ELSE record || ' ' || %(t)s END WHERE id = %(id)s",
                        {"t": last_token, "id": live.id})
                changes = tx.fetch_all("SELECT * FROM finish_game(%s, %s, %s)",
                                       (live.id, DB_RESULT[result.winner], result.reason))
        except Exception:
            log.exception("Не удалось записать результат партии %s", live.id)
            raise
        finally:
            with self._lock:
                self._games.pop(live.id, None)

        self._emit_active_game(live, None)
        by_player = {c["player_id"]: {"before": c["old_rating"], "after": c["new_rating"]} for c in changes}
        rating_changes = {color: by_player[uid] for color, uid in live.player_ids().items()}
        room = game_room(live.id)
        if last_token is not None:
            self.hub.emit("game:update", live.update_json(live.game.history[-1]), to=room)
        self.hub.emit("game:over", {"id": live.id, "result": live.result_json(),
                                    "rating_changes": rating_changes, "clocks": live.clocks_json()}, to=room)

    def _emit_active_game(self, live: LiveGame, game_id: int | None) -> None:
        """Игроки узнают, что у них появилась (или закончилась) партия, в которую нужно вернуться."""
        for uid in live.player_ids().values():
            self.hub.emit("user:active_game", {"game_id": game_id}, to=user_room(uid))

    def is_playing(self, user_id: int) -> bool:
        return any(user_id in live.player_ids().values() for live in self.live_games())

