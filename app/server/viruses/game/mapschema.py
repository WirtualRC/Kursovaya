"""Формат схемы поля и её проверка (условие целостности 11).

Схема поля — JSON-объект::

    {"size": 12,
     "walls": [[9, 1, ...], ...],
     "pieces": [{"cell": [0, 0], "color": "blue", "kind": "cross"},
                {"cell": [11, 11], "color": "red", "kind": "cross"}]}

walls[r][c] — маска стен клетки (1 верх, 2 право, 4 низ, 8 лево). Стена между
соседними клетками указывается у обеих клеток. Стартовые крестики: синий в (0, 0),
красный в (n−1, n−1).
"""

from __future__ import annotations

from typing import Any

from .rules import BLUE, BOTTOM, COLORS, CROSS, KINDS, LEFT, RED, RIGHT, SIZES, TOP, Layout


class LayoutError(ValueError):
    """Схема поля некорректна; сообщение понятно администратору."""


def _is_int(value: Any) -> bool:
    # bool — подкласс int, но true/false в схеме поля — ошибка.
    return isinstance(value, int) and not isinstance(value, bool)


def validate_layout(data: Any) -> Layout:
    """Проверить схему поля и вернуть геометрию карты; при ошибке — LayoutError."""
    if not isinstance(data, dict):
        raise LayoutError("Схема поля должна быть JSON-объектом")
    for key in ("size", "walls", "pieces"):
        if key not in data:
            raise LayoutError(f"В схеме поля нет поля «{key}»")

    size = data["size"]
    if not _is_int(size) or size not in SIZES:
        sizes = ", ".join(map(str, SIZES))
        raise LayoutError(f"Недопустимый размер поля {size!r}; допустимые: {sizes}")

    _check_walls(data["walls"], size)
    _check_pieces(data["pieces"], size)
    return Layout.from_dict(data)


def _check_walls(walls: Any, n: int) -> None:
    if not isinstance(walls, list) or len(walls) != n or any(
        not isinstance(row, list) or len(row) != n for row in walls
    ):
        raise LayoutError(f"Массив стен должен иметь размер {n}×{n}")
    for r in range(n):
        for c in range(n):
            mask = walls[r][c]
            if not _is_int(mask) or not 0 <= mask <= 15:
                raise LayoutError(f"Маска стен клетки [{r}, {c}] должна быть целым числом от 0 до 15")

    for i in range(n):
        for (r, c), side, name in (
            ((0, i), TOP, "верхняя"),
            ((n - 1, i), BOTTOM, "нижняя"),
            ((i, 0), LEFT, "левая"),
            ((i, n - 1), RIGHT, "правая"),
        ):
            if not walls[r][c] & side:
                raise LayoutError(f"Внешняя граница не закрыта: у клетки [{r}, {c}] нет стены ({name} сторона)")

    for r in range(n):
        for c in range(n):
            if c + 1 < n and bool(walls[r][c] & RIGHT) != bool(walls[r][c + 1] & LEFT):
                raise LayoutError(f"Стена между клетками [{r}, {c}] и [{r}, {c + 1}] описана только у одной из них")
            if r + 1 < n and bool(walls[r][c] & BOTTOM) != bool(walls[r + 1][c] & TOP):
                raise LayoutError(f"Стена между клетками [{r}, {c}] и [{r + 1}, {c}] описана только у одной из них")


def _check_pieces(pieces: Any, n: int) -> None:
    if not isinstance(pieces, list):
        raise LayoutError("Поле «pieces» должно быть списком фигур")
    occupied: dict[tuple[int, int], tuple[str, str]] = {}
    for number, piece in enumerate(pieces, start=1):
        if not isinstance(piece, dict) or not {"cell", "color", "kind"} <= piece.keys():
            raise LayoutError(f"Фигура № {number} должна быть объектом с полями cell, color, kind")
        cell = piece["cell"]
        if not isinstance(cell, list) or len(cell) != 2 or not all(_is_int(x) for x in cell):
            raise LayoutError(f"Клетка фигуры № {number} должна быть парой чисел [строка, столбец]")
        r, c = cell
        if not (0 <= r < n and 0 <= c < n):
            raise LayoutError(f"Фигура № {number} вне поля: [{r}, {c}]")
        if piece["color"] not in COLORS:
            raise LayoutError(f"Неизвестный цвет фигуры № {number}: {piece['color']!r}")
        if piece["kind"] not in KINDS:
            raise LayoutError(f"Неизвестный вид фигуры № {number}: {piece['kind']!r}")
        if (r, c) in occupied:
            raise LayoutError(f"Две фигуры в клетке [{r}, {c}]")
        occupied[(r, c)] = (piece["color"], piece["kind"])

    if occupied.get((0, 0)) != (BLUE, CROSS):
        raise LayoutError("В левом верхнем углу [0, 0] должен стоять синий крестик")
    if occupied.get((n - 1, n - 1)) != (RED, CROSS):
        raise LayoutError(f"В правом нижнем углу [{n - 1}, {n - 1}] должен стоять красный крестик")
