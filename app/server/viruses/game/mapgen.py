"""Генерация случайной карты (подраздел 3.2.3).

Сначала рандомизированным алгоритмом Прима строится лабиринт — остовное дерево
клеток, затем часть оставшихся стен убирается, чтобы появились обходные пути.
Второй этап только убирает стены, поэтому поле всегда связно.
"""

from __future__ import annotations

import random
from typing import Optional

from .rules import BLUE, BOTTOM, CROSS, LEFT, RED, RIGHT, SIZES, TOP

# Внутренняя стена: (vertical, i, j). Вертикальная разделяет (i, j) и (i, j+1),
# горизонтальная — (i, j) и (i+1, j).
Wall = tuple[bool, int, int]


def generate_layout(size: int, removal: float = 0.5, rng: Optional[random.Random] = None) -> dict:
    """Случайная схема поля в формате mapschema.

    size — размер из таблицы 1; removal — вероятность убрать каждую стену,
    оставшуюся после построения лабиринта; rng — генератор случайных чисел
    (передаётся, чтобы карту можно было воспроизвести).
    """
    if size not in SIZES:
        raise ValueError(f"Неподдерживаемый размер поля: {size}")
    if not 0 <= removal <= 1:
        raise ValueError(f"Вероятность removal должна быть от 0 до 1, а не {removal}")
    rng = rng or random.Random()

    closed = _prim_maze(size, rng)
    # Перебор в фиксированном порядке, чтобы результат зависел только от rng.
    for wall in sorted(closed):
        if rng.random() < removal:
            closed.discard(wall)

    return {
        "size": size,
        "walls": _wall_masks(size, closed),
        "pieces": [
            {"cell": [0, 0], "color": BLUE, "kind": CROSS},
            {"cell": [size - 1, size - 1], "color": RED, "kind": CROSS},
        ],
    }


def _prim_maze(size: int, rng: random.Random) -> set[Wall]:
    """Лабиринт алгоритмом Прима; возвращает множество закрытых внутренних стен."""
    closed: set[Wall] = {(True, i, j) for i in range(size) for j in range(size - 1)}
    closed |= {(False, i, j) for i in range(size - 1) for j in range(size)}
    visited = [[False] * size for _ in range(size)]
    frontier: list[Wall] = []

    def visit(i: int, j: int) -> None:
        visited[i][j] = True
        # Стены вокруг новой клетки становятся граничными.
        if i > 0:
            frontier.append((False, i - 1, j))
        if i + 1 < size:
            frontier.append((False, i, j))
        if j > 0:
            frontier.append((True, i, j - 1))
        if j + 1 < size:
            frontier.append((True, i, j))

    visit(rng.randrange(size), rng.randrange(size))
    while frontier:
        # Случайная граничная стена: меняем с последней и снимаем за O(1).
        k = rng.randrange(len(frontier))
        frontier[k], frontier[-1] = frontier[-1], frontier[k]
        vertical, i, j = frontier.pop()
        i2, j2 = (i, j + 1) if vertical else (i + 1, j)
        # Стена убирается, только если разделяет посещённую и непосещённую клетку.
        if visited[i][j] != visited[i2][j2]:
            closed.discard((vertical, i, j))
            visit(*((i2, j2) if visited[i][j] else (i, j)))
    return closed


def _wall_masks(size: int, closed: set[Wall]) -> list[list[int]]:
    """Маски стен клеток; внешняя граница закрыта, внутренние стены — у обеих клеток."""
    walls = []
    for i in range(size):
        row = []
        for j in range(size):
            mask = 0
            if i == 0 or (False, i - 1, j) in closed:
                mask |= TOP
            if i == size - 1 or (False, i, j) in closed:
                mask |= BOTTOM
            if j == 0 or (True, i, j - 1) in closed:
                mask |= LEFT
            if j == size - 1 or (True, i, j) in closed:
                mask |= RIGHT
            row.append(mask)
        walls.append(row)
    return walls
