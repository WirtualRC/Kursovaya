"""Запись партии: имена клеток, токены, разбор и round-trip."""

import pytest

from tests.game.helpers import FakeTime, make_game
from viruses.game.record import (LETTERS, RecordEntry, append, cell_name, color_of, format_action, parse_cell,
                                 parse_record, series_of)
from viruses.game.rules import BLUE, RED, SQUARE, Action


def test_letters_skip_i():
    assert len(LETTERS) == 25 and "I" not in LETTERS


@pytest.mark.parametrize("cell, name", [
    ((0, 0), "A1"), ((2, 2), "C3"), ((3, 3), "D4"), ((0, 8), "J1"), ((24, 24), "Z25"), ((9, 7), "H10"),
])
def test_cell_names(cell, name):
    assert cell_name(cell) == name
    assert parse_cell(name) == cell


@pytest.mark.parametrize("name", ["I3", "A0", "A26", "a1", "A01", "", "AA1", "1A", "A1 "])
def test_parse_cell_errors(name):
    with pytest.raises(ValueError):
        parse_cell(name)


def test_cell_name_out_of_range():
    with pytest.raises(ValueError):
        cell_name((25, 0))


def test_format_action_and_entry():
    assert format_action(Action(1, 1, BLUE, (2, 2), "place", 118.4)) == "C3/118.4"
    assert format_action(Action(4, 2, RED, (3, 3), "capture", 117.9)) == "xD4/117.9"
    assert format_action(Action(1, 1, BLUE, (0, 0), "place", 120)) == "A1/120.0"
    assert format_action(RecordEntry((3, 3), True, 0.0)) == "xD4/0.0"


def test_append():
    first = Action(1, 1, BLUE, (2, 2), "place", 118.4)
    second = Action(2, 1, BLUE, (3, 3), "capture", 117.9)
    assert append("", first) == "C3/118.4"
    assert append(None, first) == "C3/118.4"
    assert append("C3/118.4", second) == "C3/118.4 xD4/117.9"


def test_parse_record():
    assert parse_record("C3/118.4 xD4/117.9") == [
        RecordEntry((2, 2), False, 118.4), RecordEntry((3, 3), True, 117.9)]
    assert parse_record("") == [] and parse_record(None) == []


@pytest.mark.parametrize("text", [
    "C3", "C3/118", "C3/118.45", "C3/.4", "C3/118.4  D4/1.0", " C3/1.0", "C3/1.0 ", "yC3/1.0", "I3/1.0",
    "C3/-1.0", "C26/1.0", "XD4/1.0", "C3/1,0", "C3/118.4\nD4/1.0",
])
def test_parse_record_errors(text):
    with pytest.raises(ValueError):
        parse_record(text)


def test_round_trip_from_game():
    t = FakeTime()
    game = make_game(size=11, now=t, pieces={(0, 2): (RED, "cross"), (5, 5): (RED, SQUARE)})
    record = ""
    for cell, delay in [((0, 1), 3), ((0, 2), 1.25), ((1, 1), 0.7), ((10, 9), 4), ((9, 9), 2), ((8, 8), 0.3)]:
        t.t += delay
        record = append(record, game.act(cell))
    assert record.startswith("B1/180.5 xC1/") and len(record.split(" ")) == 6
    entries = parse_record(record)
    assert [(e.cell, e.capture, e.clock) for e in entries] == [
        (a.cell, a.kind == "capture", a.clock) for a in game.history]
    assert " ".join(format_action(e) for e in entries) == record


@pytest.mark.parametrize("number, color, series", [
    (1, BLUE, 1), (3, BLUE, 1), (4, RED, 2), (6, RED, 2), (7, BLUE, 3), (12, RED, 4),
])
def test_color_and_series_of(number, color, series):
    assert color_of(number) == color
    assert series_of(number) == series


def test_color_of_zero():
    with pytest.raises(ValueError):
        color_of(0)
