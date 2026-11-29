"""«Второй игрок» для ручной проверки: входит под учётной записью и играет случайными допустимыми действиями.

Примеры (из app/server, сервер запущен на 8000):
    .venv\\Scripts\\python tools\\fake_player.py --user petri_dish --map 3
    .venv\\Scripts\\python tools\\fake_player.py --user petri_dish --random-size 10
    .venv\\Scripts\\python tools\\fake_player.py --user petri_dish --join 57      # турнирная или уже идущая партия

Пароль по умолчанию — пароль тестовых игроков из наполнения (player123).
"""

from __future__ import annotations

import argparse
import json
import random
import threading
import time
import urllib.request
from http.cookiejar import CookieJar

import socketio


def login(server: str, user: str, password: str) -> str:
    """Войти через REST и вернуть cookie сессии."""
    jar = CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    body = json.dumps({"login": user, "password": password}).encode()
    request = urllib.request.Request(f"{server}/api/auth/login", data=body,
                                     headers={"Content-Type": "application/json"})
    opener.open(request)
    return "; ".join(f"{c.name}={c.value}" for c in jar)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--server", default="http://127.0.0.1:8000")
    parser.add_argument("--user", required=True)
    parser.add_argument("--password", default="player123")
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--map", type=int, help="встать в очередь на карту пула")
    target.add_argument("--random-size", type=int, help="встать в очередь на случайную карту")
    target.add_argument("--join", type=int, help="открыть партию с этим id")
    parser.add_argument("--delay", type=float, default=0.8, help="пауза перед действием, с")
    parser.add_argument("--accept-draw", action="store_true", help="соглашаться на ничью")
    args = parser.parse_args()

    sio = socketio.Client()
    done = threading.Event()
    state = {"game": None}

    def join(game_id: int) -> None:
        state["game"] = game_id
        print(f"Открываю партию {game_id}")
        sio.emit("game:join", {"id": game_id})

    @sio.on("queue:status")
    def on_queue(data):
        if data.get("in_queue"):
            print(f"В очереди {data['waiting']} с, окно ±{data['window']}")

    @sio.on("match:found")
    def on_match(data):
        join(data["game_id"])

    @sio.on("game:state")
    def on_state(data):
        state["color"] = data.get("you")
        print(f"Партия {data['id']}: {data['status']}, я — {data.get('you')}")
        if data["status"] in ("finished", "not_played"):
            print("Итог:", data.get("result"))
            done.set()

    @sio.on("mapchoice:state")
    def on_choice(data):
        if "your_pick" in data:
            return
        options = [m["id"] for m in data["maps"]] + ([None] if data["random_map_size"] else [])
        pick = random.choice(options)
        print(f"Выбираю карту {pick or 'случайную'}")
        sio.emit("mapchoice:pick", {"id": data["id"], "map_id": pick})

    @sio.on("game:legal")
    def on_legal(data):
        def act():
            time.sleep(args.delay)
            cell = random.choice(data["cells"])
            sio.emit("game:act", {"id": data["id"], "cell": cell},
                     callback=lambda ack: ack.get("error") and print("Ошибка:", ack["error"]))
        threading.Thread(target=act, daemon=True).start()

    @sio.on("game:draw_offered")
    def on_draw(data):
        if data["by"] != state.get("color"):
            print("Соперник предлагает ничью —", "соглашаюсь" if args.accept_draw else "отказываюсь")
            sio.emit("game:draw_answer", {"id": data["id"], "accept": args.accept_draw})

    @sio.on("game:over")
    def on_over(data):
        print("Партия окончена:", data["result"], data.get("rating_changes"))
        done.set()

    @sio.on("connect")
    def on_connect():
        # После переподключения возвращаемся в партию.
        if state["game"] is not None:
            join(state["game"])

    sio.connect(args.server, headers={"Cookie": login(args.server, args.user, args.password)},
                transports=["websocket"])
    if args.join:
        join(args.join)
    else:
        spec = {"map_id": args.map} if args.map else {"random_size": args.random_size}
        print("Встаю в очередь:", sio.call("queue:join", spec))
    try:
        done.wait()
    except KeyboardInterrupt:
        pass
    sio.disconnect()


if __name__ == "__main__":
    main()
