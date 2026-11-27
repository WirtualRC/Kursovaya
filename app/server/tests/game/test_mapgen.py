"""Генератор случайных карт (алгоритм Прима)."""

import random

import pytest

from viruses.game.mapgen import generate_layout
from viruses.game.mapschema import validate_layout
from viruses.game.rules import BLUE, SIZES, TIME_CONTROL, Game, Layout


def side_component(layout: Layout) -> set:
    """Клетки, достижимые из (0, 0) по сторонам."""
    seen, stack = {(0, 0)}, [(0, 0)]
    while stack:
        r, c = stack.pop()
        for nb in ((r - 1, c), (r + 1, c), (r, c - 1), (r, c + 1)):
            if nb not in seen and layout.side_open((r, c), nb):
                seen.add(nb)
                stack.append(nb)
    return seen


def passages(layout: Layout) -> int:
    n = layout.size
    return (sum(layout.side_open((r, c), (r, c + 1)) for r in range(n) for c in range(n - 1))
            + sum(layout.side_open((r, c), (r + 1, c)) for r in range(n - 1) for c in range(n)))


@pytest.mark.parametrize("size", SIZES)
@pytest.mark.parametrize("seed", [0, 1, 2])
def test_valid_and_connected(size, seed):
    layout = validate_layout(generate_layout(size, rng=random.Random(seed)))
    assert layout.size == size
    assert len(side_component(layout)) == size * size


@pytest.mark.parametrize("size", [10, 15, 25])
def test_without_removal_is_tree(size):
    layout = validate_layout(generate_layout(size, removal=0, rng=random.Random(5)))
    assert passages(layout) == size * size - 1
    assert len(side_component(layout)) == size * size


def test_full_removal_leaves_no_inner_walls():
    layout = validate_layout(generate_layout(12, removal=1, rng=random.Random(3)))
    assert passages(layout) == 2 * 12 * 11


def test_removal_adds_passages():
    layout = validate_layout(generate_layout(20, removal=0.5, rng=random.Random(9)))
    assert passages(layout) > 20 * 20 - 1


def test_same_seed_same_map():
    assert generate_layout(14, rng=random.Random(7)) == generate_layout(14, rng=random.Random(7))
    assert generate_layout(14, rng=random.Random(7)) != generate_layout(14, rng=random.Random(8))


def test_start_crosses():
    data = generate_layout(13, rng=random.Random(1))
    assert data["pieces"] == [{"cell": [0, 0], "color": "blue", "kind": "cross"},
                              {"cell": [12, 12], "color": "red", "kind": "cross"}]


def test_default_rng():
    validate_layout(generate_layout(10))


@pytest.mark.parametrize("size, removal", [(9, 0.5), (21, 0.5), (10, -0.1), (10, 1.5)])
def test_bad_arguments(size, removal):
    with pytest.raises(ValueError):
        generate_layout(size, removal)


def test_playable():
    """Допустимыми действиями партия доходит до серии красных."""
    initial, increment = TIME_CONTROL[10]
    game = Game(validate_layout(generate_layout(10, rng=random.Random(1))), initial, increment)
    for _ in range(3):
        game.act(min(game.legal_cells()))
    assert game.turn != BLUE
