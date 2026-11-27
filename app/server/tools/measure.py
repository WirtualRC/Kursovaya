"""Замеры для подраздела 3.6: задержка доставки действия второму игроку
и время выполнения основных запросов к базе данных.

Сервер должен быть запущен (run.py), база — заполнена (`flask --app viruses seed`).
    .venv\\Scripts\\python tools\\measure.py [--actions 150]
"""

from __future__ import annotations

import argparse
import statistics
import sys
import threading
import time
from pathlib import Path

import psycopg
import socketio

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from tools.fake_player import login  # noqa: E402
from viruses.config import load_config  # noqa: E402

PLAYERS = ("spore", "mutant")
RUNS = 20

QUERIES = {
    "Таблица рейтинга (50 строк)": """
        SELECT * FROM (
            SELECT u.id, u.username, u.rating,
                   (SELECT count(*) FROM rating_changes AS rc WHERE rc.user_id = u.id) AS games,
                   rank() OVER (ORDER BY u.rating DESC) AS place
            FROM users AS u WHERE u.role = 'player' AND NOT u.blocked) AS r
        ORDER BY place LIMIT 50""",
    "История партий игрока (20 строк)": """
        SELECT g.id FROM games AS g
        WHERE 2 IN (g.blue_id, g.red_id) AND g.status IN ('finished', 'not_played')
        ORDER BY g.finished_at DESC LIMIT 20""",
    "Партия для воспроизведения": """
        SELECT g.*, m.layout FROM games AS g JOIN maps AS m ON m.id = g.map_id
        WHERE g.id = (SELECT max(id) FROM games WHERE status = 'finished')""",
    "Список идущих партий": "SELECT * FROM games WHERE status = 'in_progress'",
    "Турнирная таблица": "SELECT * FROM tournament_standings((SELECT min(id) FROM tournaments))",
}


def median_ms(fn) -> float:
    times = []
    for _ in range(RUNS):
        start = time.perf_counter()
        fn()
        times.append((time.perf_counter() - start) * 1000)
    return statistics.median(times)


def measure_queries(url: str) -> None:
    print(f"\nВремя выполнения запросов (медиана из {RUNS} запусков, мс):")
    with psycopg.connect(url) as conn:
        for title, sql in QUERIES.items():
            print(f"  {title}: {median_ms(lambda: conn.execute(sql).fetchall()):.2f}")

        # Дописывание действия в запись — на временной партии в откатываемой транзакции.
        with conn.transaction(force_rollback=True):
            game = conn.execute("SELECT create_game(2, 3, (SELECT min(id) FROM maps WHERE kind = 'pool'))").fetchone()[0]
            append = "UPDATE games SET record = CASE WHEN record = '' THEN %s ELSE record || ' ' || %s END WHERE id = %s"
            ms = median_ms(lambda: conn.execute(append, ("B2/119.0", "B2/119.0", game)))
        print(f"  Дописывание действия в запись партии: {ms:.2f}")


def measure_latency(server: str, actions: int) -> None:
    """Игроки по очереди делают первое допустимое действие; замеряется время от отправки
    действия до получения соперником события game:update с этим действием."""
    sent_at: dict[int, float] = {}
    latencies: list[float] = []
    colors: dict[str, str] = {}
    counter = {"acts": 0}
    lock = threading.Lock()
    started, finished = threading.Event(), threading.Event()
    clients = {name: socketio.Client() for name in PLAYERS}

    for name, sio in clients.items():
        def on_match(data, sio=sio):
            sio.emit("game:join", {"id": data["game_id"]})
            started.set()

        def on_state(data, name=name):
            colors[name] = data.get("you")

        def on_legal(data, sio=sio):
            with lock:
                if counter["acts"] >= actions:
                    finished.set()
                    return
                counter["acts"] += 1
                sent_at[counter["acts"]] = time.perf_counter()
            sio.emit("game:act", {"id": data["id"], "cell": data["cells"][0]})

        def on_update(data, name=name):
            action = data["action"]
            if action["color"] != colors.get(name) and action["n"] in sent_at:
                latencies.append((time.perf_counter() - sent_at.pop(action["n"])) * 1000)

        sio.on("match:found", on_match)
        sio.on("game:state", on_state)
        sio.on("game:legal", on_legal)
        sio.on("game:update", on_update)
        sio.on("game:over", lambda _data: finished.set())
        sio.connect(server, headers={"Cookie": login(server, name, "player123")}, transports=["websocket"])

    for sio in clients.values():
        sio.call("queue:join", {"random_size": 25})
    started.wait(15)
    finished.wait(120)
    time.sleep(0.5)
    for sio in clients.values():
        sio.disconnect()  # незавершённую партию сервер закроет техническим поражением

    latencies.sort()
    print(f"\nЗадержка доставки действия сопернику (поле 25×25, {len(latencies)} действий), мс:")
    print(f"  медиана {statistics.median(latencies):.1f}; "
          f"95-й процентиль {latencies[int(len(latencies) * 0.95) - 1]:.1f}; максимум {latencies[-1]:.1f}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--server", default="http://127.0.0.1:8000")
    parser.add_argument("--actions", type=int, default=150)
    args = parser.parse_args()
    measure_latency(args.server, args.actions)
    measure_queries(load_config()["DATABASE_URL"])


if __name__ == "__main__":
    main()
