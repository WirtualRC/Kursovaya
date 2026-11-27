"""Запуск сервера: REST API, Socket.IO и фоновые задачи в одном процессе.

    .venv\\Scripts\\python run.py [--host 127.0.0.1] [--port 8000]

В режиме threading Flask-SocketIO работает на встроенном сервере Werkzeug;
снаружи его закрывает Nginx (HTTPS/WSS), см. app/deploy.
"""

import argparse
import logging

from viruses import create_app
from viruses.extensions import socketio
from viruses.realtime import start_background_tasks


def main() -> None:
    parser = argparse.ArgumentParser(description="Сервер ВП «Вирусы»")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.getLogger("apscheduler").setLevel(logging.WARNING)

    app = create_app()
    start_background_tasks(app)
    socketio.run(app, host=args.host, port=args.port, use_reloader=False, allow_unsafe_werkzeug=True)


if __name__ == "__main__":
    main()
