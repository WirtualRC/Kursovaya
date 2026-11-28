"""Начальное и тестовое наполнение базы данных (`flask --app viruses seed`).

- администратор и тестовые игроки (пароли — в app/README.md);
- пул карт: новые карты, сгенерированные алгоритмом Прима с фиксированными зёрнами;
- история партий: партии разыгрываются случайными допустимыми действиями по правилам
  игрового ядра и записываются через те же хранимые функции, что и в работе системы;
- турниры: завершённый (все туры сыграны), открытый для регистрации (с собственной картой
  организатора) и отменённый; одна партия аннулирована администратором.
"""

from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone
from typing import Iterator

from psycopg.types.json import Jsonb
from werkzeug.security import generate_password_hash

from .db import Database, Transaction
from .game.mapgen import generate_layout
from .game.record import append as append_record
from .game.rules import BLUE, RED, Game, Layout

ADMIN = ("admin", "admin@viruses.local", "admin123")
PLAYER_PASSWORD = "player123"
PLAYERS = ["virus_hunter", "petri_dish", "microbe", "bacillus", "spore",
           "mutant", "phage", "amoeba", "plasmid", "lab_rat"]
BLOCKED = "troll"

# Название, размер, доля убираемых стен, зерно генератора.
POOL_MAPS = [
    ("Тесная клетка", 10, 0.45, 101), ("Перекрёсток", 10, 0.65, 102),
    ("Улей", 11, 0.5, 111), ("Лабиринт", 12, 0.35, 121), ("Сота", 12, 0.6, 122),
    ("Чашка Петри", 13, 0.55, 131), ("Микроскоп", 14, 0.5, 141), ("Колония", 15, 0.45, 151),
    ("Штамм", 16, 0.55, 161), ("Карантин", 17, 0.4, 171), ("Инкубатор", 18, 0.5, 181),
    ("Эпидемия", 20, 0.5, 201), ("Большой лабиринт", 20, 0.35, 202), ("Пандемия", 25, 0.5, 251),
]

HISTORY_GAMES = 40


class _Time:
    """Время партии при розыгрыше: каждое действие занимает несколько секунд."""

    def __init__(self):
        self.value = 0.0

    def __call__(self) -> float:
        return self.value


def run_seed(db: Database, rng: random.Random | None = None) -> Iterator[str]:
    rng = rng or random.Random(2026)
    users = _create_users(db)
    yield f"Пользователи: {len(users)} (администратор {ADMIN[0]}, пароль игроков {PLAYER_PASSWORD})"

    maps = _create_maps(db)
    yield f"Карты пула: {len(maps)}"

    players = [users[name] for name in PLAYERS]
    for _ in range(HISTORY_GAMES):
        blue, red = rng.sample(players, 2)
        map_id = rng.choice(list(maps.values()))
        with db.transaction() as tx:
            game_id = tx.scalar("SELECT create_game(%s, %s, %s)", (blue, red, map_id))
            _play(tx, game_id, rng)
    yield f"Сыгранные партии: {HISTORY_GAMES}"

    _finished_tournament(db, users, maps, players, rng)
    _open_tournaments(db, users, maps, players)
    yield "Турниры: завершённый, регистрация, отменённый"

    _spread_dates(db)
    # Пример аннулирования: рейтинги пересчитываются хранимой функцией.
    game = db.scalar("SELECT min(id) FROM games WHERE status = 'finished' AND round_id IS NULL")
    db.execute("SELECT annul_game(%s, 'Игроки договорились о результате')", (game,))
    yield f"Аннулирована партия {game}"
    yield "Готово."


def _create_users(db: Database) -> dict[str, int]:
    player_hash = generate_password_hash(PLAYER_PASSWORD)
    users = {ADMIN[0]: db.scalar(
        "INSERT INTO users (username, email, password_hash, role) VALUES (%s, %s, %s, 'admin') RETURNING id",
        (ADMIN[0], ADMIN[1], generate_password_hash(ADMIN[2])))}
    for name in PLAYERS + [BLOCKED]:
        users[name] = db.scalar(
            "INSERT INTO users (username, email, password_hash, blocked) VALUES (%s, %s, %s, %s) RETURNING id",
            (name, f"{name}@viruses.local", player_hash, name == BLOCKED))
    return users


def _create_maps(db: Database) -> dict[str, int]:
    return {
        name: db.scalar(
            "INSERT INTO maps (size, name, layout, kind) VALUES (%s, %s, %s, 'pool') RETURNING id",
            (size, name, Jsonb(generate_layout(size, removal, random.Random(seed)))))
        for name, size, removal, seed in POOL_MAPS
    }


def _play(tx: Transaction, game_id: int, rng: random.Random) -> None:
    """Разыграть идущую партию случайными допустимыми действиями и завершить её."""
    row = tx.fetch_one("SELECT g.initial_time, g.increment, m.layout FROM games g"
                       " JOIN maps m ON m.id = g.map_id WHERE g.id = %s", (game_id,))
    now = _Time()
    game = Game(Layout.from_dict(row["layout"]), row["initial_time"], float(row["increment"]), now=now)
    # Часть партий доигрывается до конца по положению, остальные заканчиваются раньше —
    # сдачей, ничьей по соглашению или по времени.
    limit = 100_000 if rng.random() < 0.35 else rng.randint(30, 160)
    record = ""
    while not game.over and len(game.history) < limit:
        now.value += rng.uniform(0.5, 3.0)
        if game.check_timeout():
            break
        cells = sorted(game.legal_cells())
        record = append_record(record, game.act(rng.choice(cells)))
    if not game.over:
        score = game.score()
        ending = rng.random()
        if ending < 0.15:
            game.agree_draw()
        elif ending < 0.3:
            now.value += game.time_left(game.turn) + 1
            game.check_timeout()
        else:
            game.resign(BLUE if score[BLUE] < score[RED] else RED)

    result = game.result
    tx.execute("UPDATE games SET record = %s WHERE id = %s", (record, game_id))
    tx.fetch_all("SELECT * FROM finish_game(%s, %s, %s)",
                 (game_id, {BLUE: "blue", RED: "red", None: "draw"}[result.winner], result.reason))


def _finished_tournament(db: Database, users: dict, maps: dict, players: list[int], rng: random.Random) -> None:
    starts = datetime.now(timezone.utc) + timedelta(minutes=1)
    tid = db.scalar(
        "INSERT INTO tournaments (organizer_id, name, description, starts_at, min_players, max_players, random_map_size)"
        " VALUES (%s, 'Осенний кубок', 'Круговой турнир клуба на картах среднего размера.', %s, 4, 8, 12)"
        " RETURNING id", (users["virus_hunter"], starts))
    db.execute("SELECT set_tournament_maps(%s, %s)", (tid, [maps["Улей"], maps["Лабиринт"], maps["Сота"]]))
    for uid in players[:6]:
        db.execute("SELECT register_participant(%s, %s)", (tid, uid))
    db.scalar("SELECT start_tournament(%s)", (tid,))

    set_maps = [maps["Улей"], maps["Лабиринт"], maps["Сота"]]
    for number in range(1, 6):
        games = db.fetch_all("SELECT g.id FROM games g JOIN rounds r ON r.id = g.round_id"
                             " WHERE r.tournament_id = %s AND r.number = %s ORDER BY g.id", (tid, number))
        for g in games:
            with db.transaction() as tx:
                tx.execute("UPDATE games SET status = 'map_choice' WHERE id = %s", (g["id"],))
                tx.execute("SELECT start_game(%s, %s)", (g["id"], rng.choice(set_maps)))
                _play(tx, g["id"], rng)


def _open_tournaments(db: Database, users: dict, maps: dict, players: list[int]) -> None:
    soon = datetime.now(timezone.utc) + timedelta(days=3)
    tid = db.scalar(
        "INSERT INTO tournaments (organizer_id, name, description, starts_at, min_players, max_players, random_map_size)"
        " VALUES (%s, 'Зимний турнир', 'Открытая регистрация. Карты от 10×10 до 14×14.', %s, 4, 10, NULL)"
        " RETURNING id", (users["petri_dish"], soon))
    # Собственная карта организатора — в наборе вместе с картами пула.
    own = db.scalar(
        "INSERT INTO maps (size, name, layout, kind, author_id) VALUES (12, 'Петля Петри', %s, 'custom', %s)"
        " RETURNING id", (Jsonb(generate_layout(12, 0.7, random.Random(777))), users["petri_dish"]))
    db.execute("SELECT set_tournament_maps(%s, %s)",
               (tid, [maps["Тесная клетка"], maps["Перекрёсток"], maps["Микроскоп"], own]))
    for uid in players[1:4]:
        db.execute("SELECT register_participant(%s, %s)", (tid, uid))

    cancelled = db.scalar(
        "INSERT INTO tournaments (organizer_id, name, description, starts_at, min_players, max_players)"
        " VALUES (%s, 'Блиц на больших полях', 'Отменён: не набралось участников.', %s, 6, 12)"
        " RETURNING id", (users["microbe"], soon + timedelta(days=1)))
    db.execute("SELECT set_tournament_maps(%s, %s)", (cancelled, [maps["Эпидемия"], maps["Пандемия"]]))
    db.execute("UPDATE tournaments SET status = 'cancelled' WHERE id = %s", (cancelled,))


def _spread_dates(db: Database) -> None:
    """Разнести даты сыгранных партий и турнира по последним неделям, чтобы история выглядела живой.

    Завершённые партии неизменяемы (триггер), поэтому на время этого шага
    пользовательские триггеры отключаются — так делается только в тестовом наполнении.
    """
    with db.transaction() as tx:
        tx.execute("ALTER TABLE games DISABLE TRIGGER USER")
        tx.execute("ALTER TABLE tournaments DISABLE TRIGGER USER")
        tx.execute("""
            WITH ordered AS (
                SELECT id, row_number() OVER (ORDER BY id) AS n, count(*) OVER () AS total,
                       extract(epoch FROM finished_at - started_at) AS length
                FROM games WHERE status = 'finished'
            )
            UPDATE games AS g
            SET finished_at = now() - interval '30 days' * (1 - o.n::numeric / o.total),
                started_at  = now() - interval '30 days' * (1 - o.n::numeric / o.total)
                              - make_interval(secs => greatest(o.length, 60 + (g.id % 7) * 40))
            FROM ordered AS o WHERE o.id = g.id
        """)
        tx.execute("""
            UPDATE rounds SET starts_at = (SELECT min(g.started_at) FROM games g WHERE g.round_id = rounds.id)
            WHERE EXISTS (SELECT 1 FROM games g WHERE g.round_id = rounds.id AND g.started_at IS NOT NULL)
        """)
        tx.execute("""
            UPDATE tournaments AS t
            SET starts_at = (SELECT min(r.starts_at) FROM rounds r WHERE r.tournament_id = t.id)
            WHERE t.status = 'finished'
        """)
        tx.execute("UPDATE participations AS p SET registered_at = t.starts_at - interval '2 days'"
                   " FROM tournaments AS t WHERE t.id = p.tournament_id AND t.status = 'finished'")
        tx.execute("ALTER TABLE tournaments ENABLE TRIGGER USER")
        tx.execute("ALTER TABLE games ENABLE TRIGGER USER")



