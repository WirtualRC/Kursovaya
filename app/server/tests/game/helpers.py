"""Общие помощники тестов игрового ядра."""

from __future__ import annotations

from viruses.game.rules import (BLUE, BOTTOM, CROSS, LEFT, RED, RIGHT, SIDE_WALLS, TIME_CONTROL, TOP,
                                Game, Layout)

# Сторона -> смещение к соседу и стена соседа на той же стороне.
_NEIGHBOUR = {own: (delta, other) for delta, (own, other) in SIDE_WALLS.items()}


class FakeTime:
    """Поддельное время: тест сам двигает t."""

    def __init__(self, t: float = 1000.0):
        self.t = t

    def __call__(self) -> float:
        return self.t


def layout_dict(size: int = 10, pieces: dict | None = None, walls=()) -> dict:
    """Схема поля: граница закрыта, стартовые крестики в углах.

    pieces — {(r, c): (color, kind)} дополнительно к стартовым крестикам;
    walls — список (r, c, side): стена ставится согласованно у обеих клеток.
    """
    masks = [[0] * size for _ in range(size)]
    for i in range(size):
        masks[0][i] |= TOP
        masks[size - 1][i] |= BOTTOM
        masks[i][0] |= LEFT
        masks[i][size - 1] |= RIGHT
    for r, c, side in walls:
        masks[r][c] |= side
        (dr, dc), other = _NEIGHBOUR[side]
        if 0 <= r + dr < size and 0 <= c + dc < size:
            masks[r + dr][c + dc] |= other

    all_pieces = {(0, 0): (BLUE, CROSS), (size - 1, size - 1): (RED, CROSS)}
    all_pieces.update(pieces or {})
    return {
        "size": size,
        "walls": masks,
        "pieces": [{"cell": [r, c], "color": color, "kind": kind}
                   for (r, c), (color, kind) in sorted(all_pieces.items())],
    }


def make_layout(size: int = 10, pieces: dict | None = None, walls=()) -> Layout:
    return Layout.from_dict(layout_dict(size, pieces, walls))


def make_game(size: int = 10, pieces: dict | None = None, walls=(), now=None) -> Game:
    """Партия с контролем времени по таблице 1 и поддельным временем."""
    initial, increment = TIME_CONTROL[size]
    return Game(make_layout(size, pieces, walls), initial, increment, now or FakeTime())


def play(game: Game, *cells) -> None:
    for cell in cells:
        game.act(cell)
