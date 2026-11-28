"""Модули реального времени: игровой модуль, подбор соперника, вызовы, планировщик турниров.

`init_realtime` создаёт объекты и регистрирует события Socket.IO;
`start_background_tasks` восстанавливает идущие партии и запускает APScheduler
(вызывается только при запуске сервера, не в командах CLI и не в тестах).
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Callable

from apscheduler.schedulers.background import BackgroundScheduler
from flask import Flask

from ..db import Database
from ..extensions import socketio
from .challenges import Challenges
from .events import register_events
from .hub import Hub
from .manager import GameManager
from .matchmaking import Matchmaker
from .tournaments import TournamentDirector


@dataclass
class Realtime:
    db: Database
    hub: Hub
    games: GameManager
    matchmaker: Matchmaker
    tournaments: TournamentDirector
    challenges: Challenges
    offline_grace: float = 0
    scheduler: BackgroundScheduler | None = None


def init_realtime(app: Flask, now: Callable[[], float] = time.time) -> Realtime:
    cfg = app.config
    db = app.extensions["db"]
    hub = Hub(socketio)
    games = GameManager(db, hub, cfg["RECONNECT_TIMEOUT"], now=now)
    matchmaker = Matchmaker(db, hub, games, cfg["MATCH_WINDOW_START"], cfg["MATCH_WINDOW_STEP"],
                            cfg["MATCH_WINDOW_INTERVAL"], now=now)
    rt = Realtime(
        db=db,
        hub=hub,
        games=games,
        matchmaker=matchmaker,
        tournaments=TournamentDirector(db, hub, games, cfg["NO_SHOW_TIMEOUT"], cfg["MAP_CHOICE_TIMEOUT"], now=now),
        challenges=Challenges(db, hub, games, matchmaker, cfg["CHALLENGE_TTL"], now=now),
        offline_grace=cfg["OFFLINE_GRACE"],
    )
    app.extensions["realtime"] = rt
    register_events(rt)
    return rt


def start_background_tasks(app: Flask) -> None:
    rt: Realtime = app.extensions["realtime"]
    rt.games.load_active()
    rt.tournaments.recover()

    scheduler = BackgroundScheduler(job_defaults={"coalesce": True, "max_instances": 1})
    scheduler.add_job(rt.games.tick, "interval", seconds=1, id="games")
    scheduler.add_job(rt.matchmaker.tick, "interval", seconds=1, id="matchmaking")
    scheduler.add_job(rt.challenges.tick, "interval", seconds=1, id="challenges")
    scheduler.add_job(rt.tournaments.tick, "interval", seconds=2, id="tournaments")
    scheduler.start()
    rt.scheduler = scheduler
