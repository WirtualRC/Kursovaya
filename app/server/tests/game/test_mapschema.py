"""Проверка схемы поля (условие целостности 11)."""

import copy
import re

import pytest

from tests.game.helpers import layout_dict
from viruses.game.mapschema import LayoutError, validate_layout
from viruses.game.rules import BLUE, BOTTOM, CROSS, LEFT, RED, RIGHT, SQUARE, TOP, Layout


def test_valid_layout():
    data = layout_dict(12, pieces={(5, 5): (RED, SQUARE)}, walls=[(3, 3, RIGHT)])
    layout = validate_layout(data)
    assert isinstance(layout, Layout)
    assert layout.size == 12
    assert layout.pieces[(5, 5)] == (RED, SQUARE)
    assert not layout.side_open((3, 3), (3, 4))
    assert layout.to_dict() == data


def set_wall(data, r, c, value):
    data["walls"][r][c] = value


def set_piece(data, index, **fields):
    data["pieces"][index].update(fields)


# Пары (изменение схемы, ожидаемый фрагмент сообщения).
CASES = {
    "not_object": (lambda d: None, "JSON-объектом"),
    "no_size": (lambda d: d.pop("size"), "«size»"),
    "no_walls": (lambda d: d.pop("walls"), "«walls»"),
    "no_pieces": (lambda d: d.pop("pieces"), "«pieces»"),
    "bad_size": (lambda d: d.update(size=9), "размер поля"),
    "size_string": (lambda d: d.update(size="10"), "размер поля"),
    "size_bool": (lambda d: d.update(size=True), "размер поля"),
    "size_mismatch": (lambda d: d.update(size=11), "11×11"),
    "walls_not_list": (lambda d: d.update(walls={}), "10×10"),
    "walls_rows": (lambda d: d["walls"].pop(), "10×10"),
    "walls_row_length": (lambda d: d["walls"][3].pop(), "10×10"),
    "mask_too_big": (lambda d: set_wall(d, 2, 2, 16), "от 0 до 15"),
    "mask_negative": (lambda d: set_wall(d, 2, 2, -1), "от 0 до 15"),
    "mask_bool": (lambda d: set_wall(d, 2, 2, True), "от 0 до 15"),
    "mask_float": (lambda d: set_wall(d, 2, 2, 1.0), "от 0 до 15"),
    "border_top": (lambda d: set_wall(d, 0, 4, 0), "Внешняя граница"),
    "border_bottom": (lambda d: set_wall(d, 9, 4, 0), "Внешняя граница"),
    "border_left": (lambda d: set_wall(d, 4, 0, 0), "Внешняя граница"),
    "border_right": (lambda d: set_wall(d, 4, 9, 0), "Внешняя граница"),
    "inconsistent_right": (lambda d: set_wall(d, 4, 4, RIGHT), "[4, 4] и [4, 5]"),
    "inconsistent_left": (lambda d: set_wall(d, 4, 5, LEFT), "[4, 4] и [4, 5]"),
    "inconsistent_bottom": (lambda d: set_wall(d, 4, 4, BOTTOM), "[4, 4] и [5, 4]"),
    "inconsistent_top": (lambda d: set_wall(d, 5, 4, TOP), "[4, 4] и [5, 4]"),
    "pieces_not_list": (lambda d: d.update(pieces={}), "списком"),
    "piece_not_object": (lambda d: d["pieces"].append([1, 1]), "объектом"),
    "piece_missing_field": (lambda d: d["pieces"].append({"cell": [1, 1], "color": BLUE}), "объектом"),
    "piece_bad_cell": (lambda d: d["pieces"].append({"cell": [1], "color": BLUE, "kind": CROSS}), "парой"),
    "piece_outside": (lambda d: d["pieces"].append({"cell": [10, 0], "color": BLUE, "kind": CROSS}), "вне поля"),
    "piece_negative": (lambda d: d["pieces"].append({"cell": [0, -1], "color": BLUE, "kind": CROSS}), "вне поля"),
    "piece_color": (lambda d: d["pieces"].append({"cell": [1, 1], "color": "green", "kind": CROSS}), "цвет"),
    "piece_kind": (lambda d: d["pieces"].append({"cell": [1, 1], "color": BLUE, "kind": "circle"}), "вид"),
    "two_pieces": (lambda d: d["pieces"].append({"cell": [9, 9], "color": BLUE, "kind": SQUARE}), "Две фигуры"),
    "no_blue_cross": (lambda d: d["pieces"].pop(0), "синий крестик"),
    "blue_square_in_corner": (lambda d: set_piece(d, 0, kind=SQUARE), "синий крестик"),
    "red_in_blue_corner": (lambda d: set_piece(d, 0, color=RED), "синий крестик"),
    "no_red_cross": (lambda d: d["pieces"].pop(), "красный крестик"),
    "blue_in_red_corner": (lambda d: set_piece(d, 1, color=BLUE), "красный крестик"),
}


@pytest.mark.parametrize("name", CASES)
def test_layout_errors(name):
    change, message = CASES[name]
    data = layout_dict(10)
    if name == "not_object":
        data = [data]
    else:
        change(data)
    with pytest.raises(LayoutError, match=re.escape(message)):
        validate_layout(data)


def test_layout_error_is_value_error():
    assert issubclass(LayoutError, ValueError)


def test_input_not_modified():
    data = layout_dict(10)
    original = copy.deepcopy(data)
    validate_layout(data)
    assert data == original
