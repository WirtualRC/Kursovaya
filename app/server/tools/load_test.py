"""Нагрузочная проверка требования ТЗ 4.1.4: не менее 50 одновременных партий,
обновление доходит до соперника не дольше чем за 300 мс.

Скрипт сам поднимает отдельный экземпляр сервера на временной схеме базы `viruses`
(основные данные не затрагиваются), создаёт 2·N игроков, встаёт ими в очередь на одну карту
и играет N партий одновременно: каждый игрок делает действие раз в --delay секунд.
    .venv\\Scripts\\python tools\\load_test.py [--games 50] [--seconds 60] [--delay 0.5]
"""

from __future__ import annotations

import argparse
import logging
import random
import statistics
import sys
import threading
import time
from pathlib import Path

import socketio
from psycopg.types.json import Jsonb
from werkzeug.security import generate_password_hash

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from tools.fake_player import login  # noqa: E402
from viruses import create_app  # noqa: E402
from viruses.extensions import socketio as server_socketio  # noqa: E402
from viruses.game.mapgen import generate_layout  # noqa: E402
from viruses.realtime import start_background_tasks  # noqa: E402

SCHEMA = "load_test"
PORT = 8100
PASSWORD = "load123"


def start_server():
    app = create_app({"DB_SCHEMA": SCHEMA})
    db = app.extensions["db"]
    db.recreate_schema()
    hashed = generate_password_hash(PASSWORD)
    with db.transaction() as tx:
        map_id = tx.scalar("INSERT INTO maps (size, name, layout, kind) VALUES (20, 'Нагрузка', %s, 'pool') RETURNING id",
                           (Jsonb(generate_layout(20, rng=random.Random(1))),))
    start_background_tasks(app)
    thread = threading.Thread(target=server_socketio.run, args=(app,),
                              kwargs={"host": "127.0.0.1", "port": PORT, "allow_unsafe_werkzeug": True,
                                      "use_reloader": False, "log_output": False}, daemon=True)
    thread.start()
    time.sleep(1.5)
    return app, db, map_id, hashed


class Player:
    def __init__(self, server: str, name: str, delay: float, stats: dict):
        self.name, self.delay, self.stats = name, delay, stats
        self.color = None
        self.sent_at: dict[int, float] = {}
        self.opponent: "Player | None" = None
        self.acts = 0
        self.sio = socketio.Client()
        self.sio.on("match:found", lambda d: self.sio.emit("game:join", {"id": d["game_id"]}))
        self.sio.on("game:state", self.on_state)
        self.sio.on("game:legal", self.on_legal)
        self.sio.on("game:update", self.on_update)
        self.sio.on("game:over", lambda d: stats["over"].append(d["result"]["reason"]))
        self.sio.connect(server, headers={"Cookie": login(server, name, PASSWORD)}, transports=["websocket"])

    def on_state(self, data):
        self.color = data.get("you")
        if data["status"] == "in_progress" and data.get("actions") == []:
            self.stats["started"].add(data["id"])

    def on_legal(self, data):
        def act():
            time.sleep(self.delay)
            if self.stats["stop"].is_set():
                return
            n = self.stats["next_n"].setdefault(data["id"], 0) + 1
            self.stats["sent"][(data["id"], n)] = time.perf_counter()
            self.sio.emit("game:act", {"id": data["id"], "cell": random.choice(data["cells"])},
                          callback=lambda ack: ack.get("error") and self.stats["errors"].append(ack["error"]))
        threading.Thread(target=act, daemon=True).start()

    def on_update(self, data):
        action = data["action"]
        key = (data["id"], action["n"])
        if action["color"] == self.color:
            self.stats["next_n"][data["id"]] = action["n"]
            return
        start = self.stats["sent"].pop(key, None)
        if start is not None:
            self.stats["latency"].append((time.perf_counter() - start) * 1000)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--games", type=int, default=50)
    parser.add_argument("--seconds", type=int, default=60)
    parser.add_argument("--delay", type=float, default=0.5)
    args = parser.parse_args()
    logging.basicConfig(level=logging.WARNING)
    logging.getLogger("werkzeug").setLevel(logging.CRITICAL)

    app, db, map_id, hashed = start_server()
    server = f"http://127.0.0.1:{PORT}"
    names = [f"load_{i:03d}" for i in range(2 * args.games)]
    with db.transaction() as tx:
        for i, name in enumerate(names):
            tx.execute("INSERT INTO users (username, email, password_hash, rating) VALUES (%s, %s, %s, %s)",
                       (name, f"{name}@load.test", hashed, 1500 + i % 2))

    stats = {"latency": [], "errors": [], "over": [], "started": set(), "sent": {}, "next_n": {},
             "stop": threading.Event()}
    players = [Player(server, name, args.delay, stats) for name in names]
    for p in players:
        p.sio.call("queue:join", {"map_id": map_id})
    time.sleep(3)
    live = len(app.extensions["realtime"].games.live_games())
    print(f"Одновременно идущих партий: {live}")

    time.sleep(args.seconds)
    stats["stop"].set()
    live_end = len(app.extensions["realtime"].games.live_games())
    actions = db.scalar("SELECT coalesce(sum(array_length(string_to_array(record, ' '), 1)), 0) FROM games")

    lat = sorted(stats["latency"])
    print(f"За {args.seconds} с: действий {actions}, завершено партий {len(stats['over'])}, "
          f"идёт к концу замера {live_end}, ошибок действий {len(stats['errors'])}")
    print(f"Задержка доставки действия сопернику, мс: медиана {statistics.median(lat):.1f}, "
          f"95-й процентиль {lat[int(len(lat) * 0.95) - 1]:.1f}, 99-й {lat[int(len(lat) * 0.99) - 1]:.1f}, "
          f"максимум {lat[-1]:.1f} (замеров {len(lat)})")

    # Клиент python-socketio ждёт закрытия соединения ~3 с, поэтому отключаемся параллельно.
    closers = [threading.Thread(target=p.sio.disconnect) for p in players]
    for t in closers:
        t.start()
    for t in closers:
        t.join()
    app.extensions["realtime"].scheduler.shutdown(wait=False)
    db.drop_schema()


if __name__ == "__main__":
    main()
