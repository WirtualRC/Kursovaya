"""Правила игры «Вирусы»: геометрия поля, фигуры, часы и партия.

Модуль не зависит от сети и базы данных. Координаты клеток — (row, col)
с нуля, (0, 0) — левый верхний угол. Правила — раздел 2.2.1
исследовательской части, алгоритмы — подразделы 3.2.1 и 3.2.2
проектно-конструкторской части.
"""

from __future__ import annotations

import time
from collections import deque
from dataclasses import dataclass
from types import MappingProxyType
from typing import TYPE_CHECKING, Callable, Iterable, Iterator, Mapping, NamedTuple, Optional

if TYPE_CHECKING:  # только для подсказок типов: record импортирует rules
    from .record import RecordEntry

BLUE = "blue"
RED = "red"
COLORS = (BLUE, RED)

CROSS = "cross"
SQUARE = "square"
KINDS = (CROSS, SQUARE)

ACTIONS_PER_SERIES = 3

# Размер поля -> (начальное время каждому, с; прибавка за действие, с). Таблица 1.
TIME_CONTROL: dict[int, tuple[int, float]] = {
    10: (120, 0),
    11: (180, 0.5),
    12: (200, 0.5),
    13: (200, 0.5),
    14: (240, 0.5),
    15: (300, 1),
    16: (340, 1),
    17: (360, 1),
    18: (380, 1),
    19: (380, 1),
    20: (400, 2),
    25: (500, 3),
}
SIZES = sorted(TIME_CONTROL)

# Стены клетки — битовая маска.
TOP = 1
RIGHT = 2
BOTTOM = 4
LEFT = 8

# Смещение к соседу по стороне -> (стена этой клетки, стена соседа на той же стороне).
SIDE_WALLS: dict[tuple[int, int], tuple[int, int]] = {
    (-1, 0): (TOP, BOTTOM),
    (0, 1): (RIGHT, LEFT),
    (1, 0): (BOTTOM, TOP),
    (0, -1): (LEFT, RIGHT),
}

Cell = tuple[int, int]


class Piece(NamedTuple):
    """Фигура: цвет и вид. Это кортеж, поэтому равна обычной паре (color, kind)."""

    color: str
    kind: str


def opponent(color: str) -> str:
    """Цвет соперника."""
    return RED if color == BLUE else BLUE


class IllegalAction(Exception):
    """Действие не разрешено правилами; поле не меняется, действие не тратится."""


# --------------------------------------------------------------------------- геометрия


class Layout:
    """Неизменная геометрия карты: размер, стены и начальные фигуры.

    Стены и связи между клетками не меняются в течение партии, поэтому
    связи всех клеток вычисляются один раз в конструкторе.
    """

    def __init__(self, size: int, walls: Iterable[Iterable[int]], pieces: Mapping[Cell, tuple[str, str]]):
        self.size = size
        self.walls: tuple[tuple[int, ...], ...] = tuple(tuple(row) for row in walls)
        self.pieces: Mapping[Cell, Piece] = MappingProxyType(
            {(int(r), int(c)): Piece(*p) for (r, c), p in pieces.items()}
        )
        self._links: tuple[tuple[tuple[Cell, ...], ...], ...] = tuple(
            tuple(self._compute_links((r, c)) for c in range(size)) for r in range(size)
        )

    @classmethod
    def from_dict(cls, data: dict) -> "Layout":
        """Геометрия из схемы поля (формат mapschema). Схема не проверяется."""
        pieces = {tuple(p["cell"]): (p["color"], p["kind"]) for p in data["pieces"]}
        return cls(data["size"], data["walls"], pieces)

    def to_dict(self) -> dict:
        """Схема поля в формате mapschema (обратное к from_dict)."""
        return {
            "size": self.size,
            "walls": [list(row) for row in self.walls],
            "pieces": [
                {"cell": [r, c], "color": p.color, "kind": p.kind}
                for (r, c), p in sorted(self.pieces.items())
            ],
        }

    def inside(self, cell: Cell) -> bool:
        r, c = cell
        return 0 <= r < self.size and 0 <= c < self.size

    def cells(self) -> Iterator[Cell]:
        for r in range(self.size):
            for c in range(self.size):
                yield (r, c)

    def side_open(self, a: Cell, b: Cell) -> bool:
        """Открыт ли проход между соседними по стороне клетками a и b.

        Проход закрыт, если стена на общей стороне указана хотя бы у одной из клеток.
        """
        if not (self.inside(a) and self.inside(b)):
            return False
        sides = SIDE_WALLS.get((b[0] - a[0], b[1] - a[1]))
        if sides is None:
            return False
        own, other = sides
        return not (self.walls[a[0]][a[1]] & own) and not (self.walls[b[0]][b[1]] & other)

    def linked(self, a: Cell, b: Cell) -> bool:
        """Связаны ли две соседние (из восьми) клетки с учётом стен.

        По диагонали связь есть, если открыт хотя бы один из двух путей через
        клетки, соседние по стороне. Содержимое клеток не важно.
        """
        dr, dc = b[0] - a[0], b[1] - a[1]
        if abs(dr) + abs(dc) == 1:
            return self.side_open(a, b)
        if abs(dr) == 1 and abs(dc) == 1:
            via1, via2 = (a[0], b[1]), (b[0], a[1])
            return (self.side_open(a, via1) and self.side_open(via1, b)) or (
                self.side_open(a, via2) and self.side_open(via2, b)
            )
        return False

    def _compute_links(self, cell: Cell) -> tuple[Cell, ...]:
        r, c = cell
        result = []
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                nb = (r + dr, c + dc)
                if (dr or dc) and self.inside(nb) and self.linked(cell, nb):
                    result.append(nb)
        return tuple(result)

    def links(self, cell: Cell) -> tuple[Cell, ...]:
        """Клетки, связанные с данной (до восьми)."""
        return self._links[cell[0]][cell[1]]


# --------------------------------------------------------------------------- поле


class Board:
    """Фигуры на поле; стены берутся из геометрии карты."""

    def __init__(self, layout: Layout):
        self.layout = layout
        self.size = layout.size
        self._grid: list[list[Optional[Piece]]] = [[None] * self.size for _ in range(self.size)]
        for (r, c), piece in layout.pieces.items():
            self._grid[r][c] = piece

    def at(self, cell: Cell) -> Optional[Piece]:
        """Фигура в клетке или None."""
        return self._grid[cell[0]][cell[1]]

    def legal_cells(self, color: str) -> set[Cell]:
        """Клетки, где игрок цвета color может сейчас действовать (подраздел 3.2.1).

        Обход в ширину от всех своих крестиков по своим фигурам. Клетки, связанные
        с этой «живой» частью колонии, допустимы, если они пусты или в них стоит
        крестик соперника. Группа из одних квадратов без крестика ничего не даёт.
        """
        alive: set[Cell] = set()
        queue: deque[Cell] = deque()
        for cell in self.layout.cells():
            if self.at(cell) == (color, CROSS):
                alive.add(cell)
                queue.append(cell)

        legal: set[Cell] = set()
        while queue:
            for nb in self.layout.links(queue.popleft()):
                piece = self.at(nb)
                if piece is None or (piece.color != color and piece.kind == CROSS):
                    legal.add(nb)
                elif piece.color == color and nb not in alive:
                    alive.add(nb)
                    queue.append(nb)
        return legal

    def is_legal(self, color: str, cell: Cell) -> bool:
        return self.layout.inside(cell) and cell in self.legal_cells(color)

    def apply(self, color: str, cell: Cell) -> str:
        """Действие игрока в клетке: "place" (крестик) или "capture" (квадрат).

        Недопустимое действие вызывает IllegalAction, поле при этом не меняется.
        """
        if not self.is_legal(color, cell):
            raise IllegalAction("Сюда действовать нельзя")
        target = self.at(cell)
        self._grid[cell[0]][cell[1]] = Piece(color, CROSS if target is None else SQUARE)
        return "place" if target is None else "capture"

    def count(self, color: str) -> int:
        """Число фигур цвета color (каждый крестик и квадрат — очко)."""
        return sum(1 for row in self._grid for p in row if p is not None and p.color == color)

    def to_list(self) -> list[list[Optional[list[str]]]]:
        """Поле n×n: None или [color, kind]."""
        return [[[p.color, p.kind] if p else None for p in row] for row in self._grid]


# --------------------------------------------------------------------------- часы


class Clock:
    """Часы одного игрока: запас времени и прибавка за действие.

    Функция времени now внедряется, чтобы в тестах подставлять поддельное время.
    """

    def __init__(self, initial: float, increment: float, now: Callable[[], float]):
        self.remaining = float(initial)
        self.increment = float(increment)
        self._now = now
        self._started_at: Optional[float] = None

    @property
    def running(self) -> bool:
        return self._started_at is not None

    def start(self) -> None:
        if self._started_at is None:
            self._started_at = self._now()

    def stop(self) -> None:
        if self._started_at is not None:
            self.remaining -= self._now() - self._started_at
            self._started_at = None

    def left(self) -> float:
        """Остаток времени на текущий момент, не меньше нуля."""
        spent = 0.0 if self._started_at is None else self._now() - self._started_at
        return max(0.0, self.remaining - spent)

    def expired(self) -> bool:
        return self.left() <= 0.0

    def add_increment(self) -> None:
        self.remaining += self.increment


# --------------------------------------------------------------------------- партия


@dataclass(frozen=True)
class Action:
    """Выполненное действие."""

    number: int   # порядковый номер действия в партии, с 1
    series: int   # номер серии, с 1
    color: str
    cell: Cell
    kind: str     # "place" или "capture"
    clock: float  # остаток часов игрока после действия с учётом прибавки, с точностью 0,1 с


@dataclass(frozen=True)
class Result:
    """Результат партии: winner — BLUE, RED или None (ничья)."""

    winner: Optional[str]
    reason: str  # position | timeout | resign | agreement | technical


class Game:
    """Партия с часами: серии по три действия, синие ходят первыми."""

    def __init__(self, layout: Layout, initial_time: float, increment: float,
                 now: Callable[[], float] = time.monotonic):
        self.layout = layout
        self.initial_time = float(initial_time)
        self.increment = float(increment)
        self._board = Board(layout)
        self._clocks = {color: Clock(initial_time, increment, now) for color in COLORS}
        self._turn = BLUE
        self._actions_left = ACTIONS_PER_SERIES
        self._series = 1
        self._history: list[Action] = []
        self._result: Optional[Result] = None
        # На некоторых картах у игрока нет действий уже в начальной позиции.
        self._check_position(actor=None, series_done=True)

    @classmethod
    def restore(cls, layout: Layout, initial_time: float, increment: float,
                actions: Iterable["RecordEntry"], now: Callable[[], float] = time.monotonic) -> "Game":
        """Партия, восстановленная по записи (например, после перезапуска сервера).

        Действия проигрываются с проверкой допустимости, но без учёта времени.
        Остаток часов каждого игрока берётся из его последнего действия в записи.
        Если в записи есть действия и партия не окончена, часы ходящего запускаются
        с текущего момента: время простоя сервера игроку не засчитывается.
        """
        game = cls(layout, initial_time, increment, now)
        last_clock: dict[str, float] = {}
        for entry in actions:
            if game.over:
                raise IllegalAction("В записи есть действия после окончания партии")
            color = game.turn
            cell = (int(entry.cell[0]), int(entry.cell[1]))
            kind = game._board.apply(color, cell)
            # При ошибке партия отбрасывается целиком, поэтому изменённое поле не важно.
            if entry.capture != (kind == "capture"):
                raise IllegalAction(f"Вид действия {len(game._history) + 1} не совпадает с полем")
            game._advance(Action(len(game._history) + 1, game._series, color, cell, kind, float(entry.clock)))
            last_clock[color] = float(entry.clock)

        for color, value in last_clock.items():
            game._clocks[color].remaining = value
        if game._history and not game.over:
            game._clocks[game.turn].start()
        return game

    # -- состояние

    @property
    def board(self) -> Board:
        return self._board

    @property
    def turn(self) -> str:
        """Цвет ходящего игрока."""
        return self._turn

    @property
    def actions_left(self) -> int:
        """Сколько действий осталось в текущей серии."""
        return self._actions_left

    @property
    def series(self) -> int:
        """Номер текущей серии, с 1."""
        return self._series

    @property
    def history(self) -> list[Action]:
        """Копия списка выполненных действий."""
        return list(self._history)

    @property
    def result(self) -> Optional[Result]:
        return self._result

    @property
    def over(self) -> bool:
        return self._result is not None

    def time_left(self, color: str) -> float:
        return self._clocks[color].left()

    def clock_running(self, color: str) -> bool:
        return self._clocks[color].running

    def legal_cells(self) -> set[Cell]:
        """Допустимые клетки ходящего игрока; пусто, если партия окончена."""
        return set() if self.over else self._board.legal_cells(self._turn)

    def score(self) -> dict[str, int]:
        return {color: self._board.count(color) for color in COLORS}

    # -- действия

    def check_timeout(self) -> bool:
        """Завершить партию, если у ходящего кончилось время. True — если завершили сейчас."""
        if self.over:
            return False
        clock = self._clocks[self._turn]
        if clock.running and clock.expired():
            self._finish(opponent(self._turn), "timeout")
            return True
        return False

    def act(self, cell: Cell) -> Action:
        """Действие ходящего игрока в клетке cell: постановка или захват."""
        self.check_timeout()
        if self.over:
            raise IllegalAction("Партия завершена")
        cell = (int(cell[0]), int(cell[1]))
        color = self._turn
        kind = self._board.apply(color, cell)

        clock = self._clocks[color]
        clock.add_increment()
        clock.start()  # до первого действия партии часы стоят
        action = Action(len(self._history) + 1, self._series, color, cell, kind, round(clock.left(), 1))

        if self._advance(action):
            clock.stop()
            self._clocks[self._turn].start()
        return action

    def resign(self, color: str) -> None:
        """Сдача игрока color."""
        self._finish_by(color, "resign")

    def agree_draw(self) -> None:
        """Ничья по соглашению сторон."""
        if self.over:
            raise IllegalAction("Партия завершена")
        self._finish(None, "agreement")

    def forfeit(self, color: str) -> None:
        """Техническое поражение игрока color (не вернулся вовремя)."""
        self._finish_by(color, "technical")

    # -- внутреннее

    def _advance(self, action: Action) -> bool:
        """Учесть выполненное действие: серия, окончание партии, смена очереди.

        Возвращает True, если очередь перешла к сопернику. Часы не трогает,
        чтобы этот же код годился для восстановления по записи.
        """
        self._history.append(action)
        self._actions_left -= 1
        series_done = self._actions_left == 0
        self._check_position(actor=action.color, series_done=series_done)
        if self.over or not series_done:
            return False
        self._turn = opponent(action.color)
        self._actions_left = ACTIONS_PER_SERIES
        self._series += 1
        return True

    def _check_position(self, actor: Optional[str], series_done: bool) -> None:
        """Окончание партии по положению на поле (таблица 2).

        Партия продолжается, пока действия есть у обоих. Если они остались только
        у игрока, который сейчас в середине серии, он её доигрывает. Игрок без
        действий не выигрывает, даже если его фигур больше.
        """
        has = {color: bool(self._board.legal_cells(color)) for color in COLORS}
        if all(has.values()):
            return
        blue, red = self._board.count(BLUE), self._board.count(RED)
        if any(has.values()):
            only = BLUE if has[BLUE] else RED
            if only == actor and not series_done:
                return
            only_count, other_count = (blue, red) if only == BLUE else (red, blue)
            winner = only if only_count > other_count else None
        else:
            winner = BLUE if blue > red else RED if red > blue else None
        self._finish(winner, "position")

    def _finish_by(self, loser: str, reason: str) -> None:
        if loser not in COLORS:
            raise ValueError(f"Неизвестный цвет: {loser}")
        if self.over:
            raise IllegalAction("Партия завершена")
        self._finish(opponent(loser), reason)

    def _finish(self, winner: Optional[str], reason: str) -> None:
        for clock in self._clocks.values():
            clock.stop()
        self._result = Result(winner, reason)
