"""Обёртка над движком crossfish (Rust): карта и позиция в его формате, поиск хода.

Движок необязателен: если модуль crossfish не установлен, игра против бота недоступна,
а остальной сервер работает как обычно.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from ..game.rules import BOTTOM, LEFT, RIGHT, TOP, Game, Layout

try:
    import crossfish
except ImportError:  # движок не собран для этого Python
    crossfish = None

# Сеть оценки: из переменной CROSSFISH_NET или из соседнего проекта движка.
DEFAULT_NET = Path(__file__).resolve().parents[5] / "GB_Crossfish" / "engine_rs" / "nets" / "best.nnue"

# Уровень -> (название, время на одно действие, мс).
LEVELS = {
    "easy": ("лёгкий", 100),
    "medium": ("средний", 600),
    "hard": ("сильный", 2000),
}


def available() -> bool:
    return crossfish is not None


def net_path() -> Path:
    env = os.environ.get("CROSSFISH_NET")
    return Path(env) if env else DEFAULT_NET


def nnue_available() -> bool:
    return available() and net_path().is_file()


def engine_map(layout: Layout):
    """Карта в формате движка: клетки со стенами [верх, право, низ, лево] и фигурами."""
    cells = []
    for r in range(layout.size):
        row = []
        for c in range(layout.size):
            mask = layout.walls[r][c]
            piece = layout.pieces.get((r, c))
            row.append({
                "walls": [bool(mask & side) for side in (TOP, RIGHT, BOTTOM, LEFT)],
                "occupant": [piece.color, piece.kind] if piece else None,
            })
        cells.append(row)
    return crossfish.Map.from_json(json.dumps({"size": layout.size, "cells": cells}), "bot")


def engine_position(cmap, game: Game):
    """Текущая позиция партии в формате движка."""
    board = [[tuple(p) if p else None for p in row] for row in game.board.to_list()]
    # В окончившейся партии серия может быть пустой (0 действий) — движку нужно 1..3.
    return crossfish.Position.from_state(cmap, board, game.turn, max(1, game.actions_left))


@dataclass
class Thought:
    """Итог поиска одного действия."""

    move: Optional[tuple[int, int]]
    blue_win_prob: float  # вероятность победы синих по оценке бота
    depth: int


class Engine:
    """Движок одной партии: своя таблица позиций и сеть (если есть)."""

    def __init__(self, layout: Layout, use_net: bool = True):
        if crossfish is None:
            raise RuntimeError("движок crossfish не установлен")
        self.map = engine_map(layout)
        self.engine = None
        if use_net and nnue_available():
            try:
                self.engine = crossfish.Engine(tt_mb=64, nnue=str(net_path()))
            except ValueError:  # файл сети несовместим — играем на ручной оценке
                self.engine = None
        if self.engine is None:
            self.engine = crossfish.Engine(tt_mb=64)
        self.eval_kind = self.engine.eval_kind  # "nnue" или "hce"

    def position(self, game: Game):
        """Позиция для поиска; строится под замком партии, потом партию можно менять."""
        return engine_position(self.map, game)

    def think(self, pos, turn: str, time_ms: int) -> Thought:
        res = self.engine.search(pos, time_ms=time_ms)
        blue = res.win_prob if turn == "blue" else 1 - res.win_prob  # win_prob — за ходящего
        return Thought(tuple(res.move) if res.move is not None else None, blue, res.depth)
