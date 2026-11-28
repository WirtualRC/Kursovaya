"""Партии для анимации на главной странице клиента: app/client/src/home/showcase.json.

Партии разыгрывают эвристические «игроки». Они нужны только для показа на главной странице:
игры против бота в приложении нет. Скрипт играет много партий на случайных полях 12x12–15x15
и отбирает самые зрелищные: много захватов у обеих сторон, смены лидера, близкий итог,
завершение по положению на поле.

    cd app/server
    .venv\\Scripts\\python tools\\make_showcase.py [--candidates 2000] [--count 6] [--seed 2026]
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from dataclasses import dataclass
from multiprocessing import Pool
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from viruses.game.mapgen import generate_layout  # noqa: E402
from viruses.game.rules import ACTIONS_PER_SERIES, BLUE, RED, TIME_CONTROL, Game, Layout, opponent  # noqa: E402

OUTPUT = Path(__file__).resolve().parents[2] / "client" / "src" / "home" / "showcase.json"
SIZES = (12, 13, 14, 15)
# Сколько допустимых клеток оценивать за действие: все захваты и случайная выборка постановок.
# Полный перебор не нужен — «игроку» хватает правдоподобия, а партии считаются в разы быстрее.
MAX_CANDIDATES = 40

NAMES = [
    "phage_T4", "Мицелий", "spore_lord", "Антиген", "nucleus", "Штамм_Омега", "petri_master",
    "Вибрион", "capsid", "Бактериофаг", "mutagen_x", "Ретровирус", "prion", "Лизосома",
    "helix", "Колония_7", "virion", "Пандемия", "macrophage", "Инкубатор",
]


@dataclass(frozen=True)
class Style:
    """Манера «игрока»: веса слагаемых оценки действия."""

    capture: float   # захват крестика соперника
    mobility: float  # разница числа допустимых клеток после действия
    threat: float    # разница числа крестиков под угрозой захвата: у соперника минус свои
    advance: float   # близость клетки к фигурам соперника
    noise: float     # случайность, чтобы партии не повторялись


def random_styles(rng: random.Random) -> tuple[Style, Style]:
    """Манеры двух соперников: общая основа и небольшой разброс — силы близки, борьба дольше."""
    base = Style(capture=rng.uniform(3, 6), mobility=rng.uniform(0.2, 0.5), threat=rng.uniform(0.6, 1.6),
                 advance=rng.uniform(0.2, 0.6), noise=rng.uniform(0.4, 1.0))

    def jitter() -> Style:
        return Style(*(w * rng.uniform(0.85, 1.15) for w in vars(base).values()))

    return jitter(), jitter()


def nearest_distance(cell, targets) -> int:
    """Расстояние (по Чебышёву) от клетки до ближайшей из клеток targets."""
    r, c = cell
    return min((max(abs(r - tr), abs(c - tc)) for tr, tc in targets), default=0)


def crosses_in(board, cells, color: str) -> int:
    """Сколько крестиков цвета color стоит в клетках cells (их можно захватить)."""
    return sum(1 for cell in cells if board.at(cell) == (color, "cross"))


def evaluate(game: Game, cell, style: Style, enemy_cells, rng: random.Random) -> float:
    """Оценка действия: захват + разница допустимых клеток и угроз после него + продвижение к сопернику + шум.

    Действие пробуется на поле партии и сразу отменяется. Отмена пишет во внутреннюю сетку поля:
    у Board нет копирования, а скрипт — вспомогательный инструмент, не часть сервера.
    """
    board = game.board
    me = game.turn
    enemy = opponent(me)
    before = board.at(cell)
    kind = board.apply(me, cell)
    my_cells = board.legal_cells(me)
    their_cells = board.legal_cells(enemy)
    threat = crosses_in(board, my_cells, enemy) - crosses_in(board, their_cells, me)
    board._grid[cell[0]][cell[1]] = before
    mine, theirs = len(my_cells), len(their_cells)

    score = style.mobility * (mine - theirs) + style.threat * threat
    if kind == "capture":
        score += style.capture
    score -= style.advance * nearest_distance(cell, enemy_cells)
    if theirs == 0:
        score += 30  # отрезать соперника от всех клеток — почти всегда победа
    if mine == 0:
        score -= 30  # запереть себя самого
    return score + rng.gauss(0, style.noise)


def choose(game: Game, style: Style, rng: random.Random):
    """Действие «игрока»: лучшее по оценке среди допустимых клеток (или их выборки)."""
    board = game.board
    legal = sorted(game.legal_cells())
    captures = [c for c in legal if board.at(c) is not None]
    places = [c for c in legal if board.at(c) is None]
    if len(captures) + len(places) > MAX_CANDIDATES:
        places = rng.sample(places, max(0, min(len(places), MAX_CANDIDATES - len(captures))))
    candidates = captures + places
    enemy = opponent(game.turn)
    enemy_cells = [cell for cell in board.layout.cells() if (p := board.at(cell)) is not None and p.color == enemy]
    return max(candidates, key=lambda cell: evaluate(game, cell, style, enemy_cells, rng))


def play(seed: int) -> dict:
    """Одна партия на случайном поле; возвращает запись и признаки зрелищности.

    У каждой партии свой seed: результат не зависит от того, в каком процессе она сыграна.
    """
    rng = random.Random(seed)
    size = rng.choice(SIZES)
    layout_dict = generate_layout(size, removal=rng.uniform(0.35, 0.7), rng=rng)
    initial, increment = TIME_CONTROL[size]
    # Время стоит на месте: партия кончается только по положению на поле.
    game = Game(Layout.from_dict(layout_dict), initial, increment, now=lambda: 0.0)
    styles = dict(zip((BLUE, RED), random_styles(rng)))

    moves = []
    leader = None
    lead_changes = 0
    worst = {BLUE: 0, RED: 0}  # наибольшее отставание каждой стороны по ходу партии
    while not game.over:
        cell = choose(game, styles[game.turn], rng)
        action = game.act(cell)
        moves.append([cell[0], cell[1], 1 if action.kind == "capture" else 0])
        score = game.score()
        diff = score[BLUE] - score[RED]
        worst[BLUE] = max(worst[BLUE], -diff)
        worst[RED] = max(worst[RED], diff)
        # Лидера сравниваем в конце серии, иначе он «мигает» внутри каждой серии.
        if game.actions_left == ACTIONS_PER_SERIES and abs(diff) >= 2:
            now_leader = BLUE if diff > 0 else RED
            if leader is not None and now_leader != leader:
                lead_changes += 1
            leader = now_leader

    score = game.score()
    captures = {
        color: sum(1 for a in game.history if a.color == color and a.kind == "capture") for color in (BLUE, RED)
    }
    winner = game.result.winner
    return {
        "seed": seed,
        "layout": layout_dict,
        "moves": moves,
        "result": {"winner": winner, "reason": game.result.reason},
        "score": score,
        "stats": {
            "captures": captures,
            "lead_changes": lead_changes,
            "comeback": worst[winner] if winner else 0,
            "margin": abs(score[BLUE] - score[RED]),
        },
    }


def epic_score(g: dict) -> float:
    """Зрелищность: захваты обеих сторон, смены лидера, отыгрыш победителя, длина, близкий итог."""
    s = g["stats"]
    caps = s["captures"].values()
    return (2 * min(caps) + 0.5 * max(caps) + 5 * s["lead_changes"] + 0.8 * s["comeback"]
            + 0.04 * len(g["moves"]) - 2 * s["margin"])


def suitable(g: dict) -> bool:
    """Отсев: партия кончилась по положению победой с перевесом до 8 фигур, у обоих много захватов."""
    s = g["stats"]
    return (g["result"]["reason"] == "position" and g["result"]["winner"] is not None
            and 1 <= s["margin"] <= 8 and min(s["captures"].values()) >= 8 and len(g["moves"]) >= 120)


def pick(games: list[dict], count: int) -> list[dict]:
    """Лучшие партии по зрелищности; сначала — по одной на каждый размер поля, чтобы показ был разнообразным."""
    ranked = sorted(filter(suitable, games), key=epic_score, reverse=True)
    chosen, sizes = [], set()
    for g in ranked:
        if g["layout"]["size"] not in sizes and len(chosen) < count:
            chosen.append(g)
            sizes.add(g["layout"]["size"])
    for g in ranked:
        if len(chosen) >= count:
            break
        if g not in chosen:
            chosen.append(g)
    return chosen


def with_players(g: dict, rng: random.Random) -> dict:
    """Запись для клиента: схема поля, действия [r, c, захват], итог и вымышленные игроки."""
    blue, red = rng.sample(NAMES, 2)
    return {
        "layout": g["layout"],
        "moves": g["moves"],
        "result": g["result"],
        "score": g["score"],
        "blue": {"username": blue, "rating": rng.randrange(1750, 2400)},
        "red": {"username": red, "rating": rng.randrange(1750, 2400)},
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--candidates", type=int, default=2000, help="сколько партий сыграть")
    parser.add_argument("--count", type=int, default=6, help="сколько отобрать")
    parser.add_argument("--seed", type=int, default=2026)
    args = parser.parse_args()

    # Партии независимы — играем их во всех ядрах процессора.
    seeds = range(args.seed * 100_000, args.seed * 100_000 + args.candidates)
    games = []
    with Pool() as pool:
        for g in pool.imap_unordered(play, seeds, chunksize=8):
            games.append(g)
            if len(games) % 100 == 0:
                print(f"Сыграно {len(games)} из {args.candidates}, подходят {sum(map(suitable, games))}", flush=True)

    # imap_unordered возвращает партии в случайном порядке — упорядочиваем для воспроизводимости.
    games.sort(key=lambda g: g["seed"])
    chosen = pick(games, args.count)
    if not chosen:
        sys.exit("Ни одна партия не прошла отбор — увеличьте --candidates")
    rng = random.Random(args.seed)
    showcase = [with_players(g, rng) for g in chosen]
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(showcase, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Отобрано {len(chosen)} из {sum(map(suitable, games))} подходящих; {OUTPUT} — {OUTPUT.stat().st_size // 1024} КБ")
    for g in chosen:
        s = g["stats"]
        print(f"  {g['layout']['size']}x{g['layout']['size']}: действий {len(g['moves'])}, захваты "
              f"{s['captures'][BLUE]}/{s['captures'][RED]}, смен лидера {s['lead_changes']}, отыгрыш {s['comeback']}, "
              f"счёт {g['score'][BLUE]}:{g['score'][RED]}, оценка {epic_score(g):.1f}")


if __name__ == "__main__":
    main()
