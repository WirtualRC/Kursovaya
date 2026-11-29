"""Запись партии: текст из токенов через один пробел.

Токен — `[x]<клетка>/<часы>`: `C3/118.4` — постановка, `xD4/117.9` — захват.
Часы — остаток игрока после действия, ровно один знак после точки.
Клетка — столбец буквой (без I) и номер строки с 1 сверху.
Цвет и серия не пишутся: они следуют из порядкового номера действия.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Optional, Union

from .rules import ACTIONS_PER_SERIES, BLUE, RED, Action, Cell

# Буква I пропущена, как в го, чтобы её не путали с единицей.
LETTERS = "ABCDEFGHJKLMNOPQRSTUVWXYZ"

_CELL_RE = re.compile(r"([A-HJ-Z])([1-9][0-9]?)")
_TOKEN_RE = re.compile(r"(x?)([A-HJ-Z][1-9][0-9]?)/([0-9]+\.[0-9])")


@dataclass(frozen=True)
class RecordEntry:
    """Действие, прочитанное из записи."""

    cell: Cell
    capture: bool
    clock: float


def cell_name(cell: Cell) -> str:
    """Имя клетки: (2, 0) -> "A3"."""
    r, c = cell
    if not (0 <= r < len(LETTERS) and 0 <= c < len(LETTERS)):
        raise ValueError(f"Клетка вне поля: {cell}")
    return f"{LETTERS[c]}{r + 1}"


def parse_cell(name: str) -> Cell:
    """Клетка по имени: "A3" -> (2, 0)."""
    m = _CELL_RE.fullmatch(name)
    if not m or int(m.group(2)) > len(LETTERS):
        raise ValueError(f"Неверное имя клетки: {name!r}")
    return int(m.group(2)) - 1, LETTERS.index(m.group(1))


def format_action(item: Union[Action, RecordEntry]) -> str:
    """Токен записи для действия партии или записанного действия."""
    capture = item.kind == "capture" if isinstance(item, Action) else item.capture
    return f"{'x' if capture else ''}{cell_name(item.cell)}/{item.clock:.1f}"


def append(record: Optional[str], action: Union[Action, RecordEntry]) -> str:
    """Запись, дополненная действием (запись в БД только дописывается)."""
    token = format_action(action)
    return f"{record} {token}" if record else token


def parse_record(text: Optional[str]) -> list[RecordEntry]:
    """Разбор записи. Пустая строка или None — пустой список; мусор — ValueError."""
    if not text:
        return []
    entries = []
    for number, token in enumerate(text.split(" "), start=1):
        m = _TOKEN_RE.fullmatch(token)
        if not m or int(m.group(2)[1:]) > len(LETTERS):
            raise ValueError(f"Неверный токен записи № {number}: {token!r}")
        entries.append(RecordEntry(parse_cell(m.group(2)), m.group(1) == "x", float(m.group(3))))
    return entries


def series_of(number: int) -> int:
    """Номер серии действия с порядковым номером number (оба с 1)."""
    if number < 1:
        raise ValueError(f"Номер действия начинается с 1, а не {number}")
    return (number - 1) // ACTIONS_PER_SERIES + 1


def color_of(number: int) -> str:
    """Цвет игрока, выполнившего действие number: синие ходят в нечётных сериях."""
    return BLUE if series_of(number) % 2 == 1 else RED
