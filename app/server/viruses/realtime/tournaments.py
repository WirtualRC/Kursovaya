"""Планировщик турниров и турнирные партии до их начала.

- запуск турниров в назначенное время (хранимая функция start_tournament);
- уведомление участников о начале тура;
- явка: участник открыл свою партию после начала тура; когда явились оба — выбор карты;
- неявка: через NO_SHOW_TIMEOUT после начала тура несостоявшиеся партии фиксируются функцией record_no_show;
- выбор карты (30 с): совпали — эта карта, различаются — одна из двух случайно, выбрал один — его,
  никто — случайная карта размера турнира (если не задан — случайная карта из набора).
"""

from __future__ import annotations

import logging
import random
import threading
import time
from dataclasses import dataclass, field
from typing import Callable, Optional

from ..db import Database
from ..errors import AppError, Conflict, Forbidden, NotFound
from ..game.rules import BLUE, COLORS, RED
from ..games.service import game_json, load_game_row
from ..maps.service import create_random_map, map_json
from .hub import Hub, color_room, game_room, user_room
from .live import iso
from .manager import GameManager

log = logging.getLogger(__name__)

RANDOM = None  # выбор «случайная карта»


@dataclass
class MapChoice:
    game_id: int
    players: dict[str, int]          # цвет → id пользователя
    maps: list[dict]                 # карты набора турнира (MapInfo)
    random_size: Optional[int]
    deadline: float
    picks: dict[str, Optional[int]] = field(default_factory=dict)  # нет ключа — не выбрал

    def state(self, you: Optional[str]) -> dict:
        return {
            "id": self.game_id,
            "deadline": iso(self.deadline),
            "maps": self.maps,
            "random_map_size": self.random_size,
            "you": you,
            "picked": {c: c in self.picks for c in COLORS},
            **({"your_pick": self.picks[you]} if you in self.picks else {}),
        }


class TournamentDirector:
    def __init__(self, db: Database, hub: Hub, games: GameManager, no_show_timeout: int,
                 map_choice_timeout: int, now: Callable[[], float] = time.time):
        self.db = db
        self.hub = hub
        self.games = games
        self.no_show_timeout = no_show_timeout
        self.map_choice_timeout = map_choice_timeout
        self.now = now
        self._lock = threading.RLock()
        self._presence: dict[int, set[int]] = {}          # партия → явившиеся игроки
        self._sockets: dict[int, dict[str, int]] = {}     # партия → сокет → пользователь
        self._choices: dict[int, MapChoice] = {}
        self._announced: set[int] = set()                 # туры, о начале которых сообщено

    # ---------------------------------------------------------------- фоновая задача

    def recover(self) -> None:
        """После перезапуска: выбор карты начинается заново."""
        for row in self.db.fetch_all("SELECT id FROM games WHERE status = 'map_choice'"):
            self._open_choice(row["id"])

    def tick(self) -> None:
        for step in (self._start_due_tournaments, self._announce_rounds,
                     self._record_no_shows, self._resolve_expired_choices):
            try:
                step()
            except Exception:
                log.exception("Ошибка планировщика турниров (%s)", step.__name__)

    def _start_due_tournaments(self) -> None:
        due = self.db.fetch_all(
            "SELECT id FROM tournaments WHERE status = 'registration' AND starts_at <= now()")
        for row in due:
            started = self.db.scalar("SELECT start_tournament(%s)", (row["id"],))
            log.info("Турнир %s %s", row["id"], "начался" if started else "отменён: мало участников")

    def _announce_rounds(self) -> None:
        rounds = self.db.fetch_all("""
            SELECT r.id, r.number, t.id AS tournament_id, t.name
            FROM rounds AS r JOIN tournaments AS t ON t.id = r.tournament_id
            WHERE t.status = 'in_progress' AND r.starts_at IS NOT NULL
              AND r.starts_at > now() - make_interval(secs => %s)
        """, (self.no_show_timeout,))
        for rnd in rounds:
            if rnd["id"] in self._announced:
                continue
            self._announced.add(rnd["id"])
            games = self.db.fetch_all("SELECT id, blue_id, red_id FROM games WHERE round_id = %s", (rnd["id"],))
            game_of = {uid: g["id"] for g in games for uid in (g["blue_id"], g["red_id"])}
            participants = self.db.fetch_all(
                "SELECT user_id FROM participations WHERE tournament_id = %s", (rnd["tournament_id"],))
            for p in participants:
                self.hub.emit("tournament:round_started", {
                    "tournament_id": rnd["tournament_id"], "tournament_name": rnd["name"],
                    "round": rnd["number"], "game_id": game_of.get(p["user_id"]),
                }, to=user_room(p["user_id"]))

    def _record_no_shows(self) -> None:
        overdue = self.db.fetch_all("""
            SELECT g.id, g.blue_id, g.red_id
            FROM games AS g
            JOIN rounds AS r ON r.id = g.round_id
            JOIN tournaments AS t ON t.id = r.tournament_id
            WHERE g.status = 'scheduled' AND t.status = 'in_progress'
              AND r.starts_at <= now() - make_interval(secs => %s)
        """, (self.no_show_timeout,))
        for game in overdue:
            with self._lock:
                present = self._presence.pop(game["id"], set())
            self.db.execute("SELECT record_no_show(%s, %s, %s)",
                            (game["id"], game["blue_id"] not in present, game["red_id"] not in present))
            self.hub.emit("game:state", game_json(load_game_row(self.db, game["id"])), to=game_room(game["id"]))

    def _resolve_expired_choices(self) -> None:
        with self._lock:
            expired = [c for c in self._choices.values() if c.deadline <= self.now()]
        for choice in expired:
            self._resolve(choice)

    # ---------------------------------------------------------------- игроки на странице партии

    def join(self, sid: str, user_id: int, row: dict) -> None:
        """Сокет открыл запланированную партию или партию на выборе карты."""
        game_id = row["id"]
        color = BLUE if row["blue_id"] == user_id else RED if row["red_id"] == user_id else None
        self.hub.open_game(sid, game_id, color)
        with self._lock:
            self._sockets.setdefault(game_id, {})[sid] = user_id
        self.hub.emit("game:state", {**game_json(row), "you": color, "no_show_deadline": self._no_show_deadline(row)},
                      to=sid)

        if row["status"] == "map_choice":
            with self._lock:
                choice = self._choices.get(game_id)
            if choice is None:
                choice = self._open_choice(game_id)
            if color is not None:
                self.hub.emit("mapchoice:state", choice.state(color), to=sid)
        elif row["status"] == "scheduled" and color is not None and self._round_running(game_id):
            with self._lock:
                present = self._presence.setdefault(game_id, set())
                present.add(user_id)
                both = {row["blue_id"], row["red_id"]} <= present
            if both:
                self._begin_map_choice(game_id)

    def leave(self, sid: str, game_id: int) -> None:
        with self._lock:
            self._sockets.get(game_id, {}).pop(sid, None)

    def _round_running(self, game_id: int) -> bool:
        return bool(self.db.scalar("""
            SELECT r.starts_at IS NOT NULL AND t.status = 'in_progress'
            FROM games AS g JOIN rounds AS r ON r.id = g.round_id JOIN tournaments AS t ON t.id = r.tournament_id
            WHERE g.id = %s
        """, (game_id,)))

    def _no_show_deadline(self, row: dict) -> Optional[str]:
        if row["status"] != "scheduled":
            return None
        started = self.db.scalar(
            "SELECT extract(epoch FROM r.starts_at) FROM games g JOIN rounds r ON r.id = g.round_id WHERE g.id = %s",
            (row["id"],))
        return None if started is None else iso(float(started) + self.no_show_timeout)

    # ---------------------------------------------------------------- выбор карты

    def _begin_map_choice(self, game_id: int) -> None:
        if self.db.execute("UPDATE games SET status = 'map_choice' WHERE id = %s AND status = 'scheduled'",
                           (game_id,)) == 0:
            return
        with self._lock:
            self._presence.pop(game_id, None)
        choice = self._open_choice(game_id)
        row = load_game_row(self.db, game_id)
        for color, uid in choice.players.items():
            self.hub.emit("game:state", {**game_json(row), "you": color}, to=color_room(game_id, color))
            self.hub.emit("mapchoice:state", choice.state(color), to=color_room(game_id, color))

    def _open_choice(self, game_id: int) -> MapChoice:
        info = self.db.fetch_one("""
            SELECT g.blue_id, g.red_id, t.id AS tournament_id, t.random_map_size
            FROM games AS g JOIN rounds AS r ON r.id = g.round_id JOIN tournaments AS t ON t.id = r.tournament_id
            WHERE g.id = %s
        """, (game_id,))
        maps = self.db.fetch_all("""
            SELECT m.id, m.name, m.size, m.kind, m.layout
            FROM tournament_maps AS tm JOIN maps AS m ON m.id = tm.map_id
            WHERE tm.tournament_id = %s ORDER BY m.size, m.name
        """, (info["tournament_id"],))
        choice = MapChoice(game_id, {BLUE: info["blue_id"], RED: info["red_id"]}, [map_json(m) for m in maps],
                           info["random_map_size"], self.now() + self.map_choice_timeout)
        with self._lock:
            return self._choices.setdefault(game_id, choice)

    def pick(self, user_id: int, game_id: int, map_id: Optional[int]) -> None:
        with self._lock:
            choice = self._choices.get(game_id)
            if choice is None:
                raise NotFound("Выбор карты в этой партии не идёт")
            color = next((c for c, uid in choice.players.items() if uid == user_id), None)
            if color is None:
                raise Forbidden("Вы не участвуете в этой партии")
            if map_id is RANDOM and choice.random_size is None:
                raise AppError("Случайная карта в этом турнире недоступна")
            if map_id is not RANDOM and map_id not in {m["id"] for m in choice.maps}:
                raise AppError("Карты нет в наборе турнира")
            if color in choice.picks:
                raise Conflict("Карта уже выбрана")
            choice.picks[color] = map_id
            done = len(choice.picks) == 2
        for c in COLORS:
            self.hub.emit("mapchoice:state", choice.state(c), to=color_room(game_id, c))
        if done:
            self._resolve(choice)

    def _resolve(self, choice: MapChoice) -> None:
        with self._lock:
            if self._choices.pop(choice.game_id, None) is None:
                return  # уже решено другим потоком
            options = list(choice.picks.values())
            sockets = dict(self._sockets.get(choice.game_id, {}))

        if len(options) == 2 and options[0] != options[1]:
            chosen = random.choice(options)
        elif options:
            chosen = options[0]
        elif choice.random_size is not None:
            chosen = RANDOM
        else:
            chosen = random.choice(choice.maps)["id"]

        try:
            with self.db.transaction() as tx:
                map_id = chosen if chosen is not RANDOM else create_random_map(tx, choice.random_size)["id"]
                tx.execute("SELECT start_game(%s, %s)", (choice.game_id, map_id))
        except Exception:
            log.exception("Не удалось начать турнирную партию %s", choice.game_id)
            return

        live = self.games.start(choice.game_id)
        for sid, uid in sockets.items():
            self.games.join(sid, uid, live)
        with self._lock:
            self._sockets.pop(choice.game_id, None)
