"""Связи клеток, допустимые действия и серии."""

import pytest

from tests.game.helpers import layout_dict, make_game, make_layout, play
from viruses.game.rules import (BLUE, BOTTOM, CROSS, LEFT, RED, RIGHT, SIZES, SQUARE, TIME_CONTROL, TOP,
                                IllegalAction, Layout, Piece, opponent)


def test_constants():
    assert opponent(BLUE) == RED and opponent(RED) == BLUE
    assert SIZES == [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 25]
    assert TIME_CONTROL[12] == (200, 0.5) and TIME_CONTROL[25] == (500, 3)
    assert Piece(BLUE, CROSS) == (BLUE, CROSS)


class TestLinks:
    def test_eight_neighbours_without_walls(self):
        layout = make_layout()
        assert set(layout.links((0, 0))) == {(0, 1), (1, 0), (1, 1)}
        assert len(layout.links((5, 5))) == 8

    def test_side_wall_blocks_side_link(self):
        layout = make_layout(walls=[(0, 0, RIGHT)])
        assert (0, 1) not in layout.links((0, 0))
        assert (0, 0) not in layout.links((0, 1))
        assert (1, 1) in layout.links((0, 0))  # диагональ идёт через (1, 0)

    def test_wall_described_at_one_cell_still_blocks(self):
        data = layout_dict()
        data["walls"][4][4] |= BOTTOM  # у (5, 4) верхней стены нет
        layout = Layout.from_dict(data)
        assert not layout.side_open((4, 4), (5, 4))
        assert not layout.side_open((5, 4), (4, 4))

    def test_diagonal_open_while_one_path_open(self):
        layout = make_layout(walls=[(0, 0, RIGHT), (1, 1, TOP)])  # путь через (1, 0) открыт
        assert (1, 1) in layout.links((0, 0))

    @pytest.mark.parametrize("walls", [
        [(0, 0, RIGHT), (1, 0, RIGHT)],
        [(0, 0, RIGHT), (0, 0, BOTTOM)],
        [(0, 1, BOTTOM), (1, 0, RIGHT)],
        [(0, 1, BOTTOM), (0, 0, BOTTOM)],
    ])
    def test_diagonal_closed_when_both_paths_closed(self, walls):
        layout = make_layout(walls=walls)
        assert (1, 1) not in layout.links((0, 0))
        assert (0, 0) not in layout.links((1, 1))

    def test_other_diagonal_direction(self):
        layout = make_layout(walls=[(4, 5, LEFT), (4, 5, BOTTOM)])
        assert (5, 4) not in layout.links((4, 5))
        assert (5, 4) in make_layout(walls=[(4, 5, LEFT)]).links((4, 5))

    def test_diagonal_ignores_pieces_in_between(self):
        game = make_game(pieces={(0, 1): (RED, SQUARE), (1, 0): (RED, SQUARE)})
        assert game.board.legal_cells(BLUE) == {(1, 1)}


class TestLegalCells:
    def test_start_position(self):
        game = make_game()
        assert game.legal_cells() == {(0, 1), (1, 0), (1, 1)}
        assert game.board.legal_cells(RED) == {(9, 8), (8, 9), (8, 8)}

    def test_chain_through_own_squares(self):
        game = make_game(pieces={(0, 1): (BLUE, SQUARE), (0, 2): (BLUE, SQUARE)})
        assert (0, 3) in game.legal_cells()

    def test_squares_without_cross_give_nothing(self):
        game = make_game(pieces={(5, 5): (BLUE, SQUARE), (5, 6): (BLUE, SQUARE)})
        legal = game.board.legal_cells(BLUE)
        assert (5, 7) not in legal and (4, 4) not in legal
        assert legal == {(0, 1), (1, 0), (1, 1)}

    def test_own_pieces_and_enemy_squares_unavailable(self):
        game = make_game(pieces={(0, 1): (RED, SQUARE), (1, 0): (BLUE, SQUARE)})
        legal = game.board.legal_cells(BLUE)
        assert (0, 1) not in legal and (0, 0) not in legal and (1, 0) not in legal
        assert not game.board.is_legal(BLUE, (0, 1))

    def test_capture_only_crosses(self):
        game = make_game(pieces={(0, 1): (RED, CROSS), (1, 0): (RED, SQUARE)})
        assert (0, 1) in game.legal_cells()
        assert (1, 0) not in game.legal_cells()

    def test_capture_turns_cross_into_square(self):
        game = make_game(pieces={(0, 1): (RED, CROSS)})
        action = game.act((0, 1))
        assert action.kind == "capture"
        assert game.board.at((0, 1)) == Piece(BLUE, SQUARE)

    def test_place_creates_cross(self):
        game = make_game()
        assert game.act((1, 1)).kind == "place"
        assert game.board.at((1, 1)) == (BLUE, CROSS)

    def test_new_cross_usable_in_same_series(self):
        game = make_game()
        play(game, (1, 1), (2, 2))
        assert game.board.at((2, 2)) == (BLUE, CROSS)

    def test_outside_cells_illegal(self):
        game = make_game()
        assert not game.board.is_legal(BLUE, (-1, 0))
        assert not game.board.is_legal(BLUE, (0, 10))

    def test_board_to_list_and_count(self):
        game = make_game(pieces={(3, 3): (RED, SQUARE)})
        grid = game.board.to_list()
        assert grid[0][0] == [BLUE, CROSS] and grid[3][3] == [RED, SQUARE] and grid[1][1] is None
        assert game.score() == {BLUE: 1, RED: 2}


class TestSeries:
    def test_three_actions_then_switch(self):
        game = make_game()
        play(game, (0, 1), (0, 2))
        assert (game.turn, game.actions_left, game.series) == (BLUE, 1, 1)
        game.act((0, 3))
        assert (game.turn, game.actions_left, game.series) == (RED, 3, 2)
        play(game, (9, 8), (9, 7), (9, 6))
        assert (game.turn, game.series) == (BLUE, 3)
        assert [(a.number, a.series, a.color) for a in game.history] == [
            (1, 1, BLUE), (2, 1, BLUE), (3, 1, BLUE), (4, 2, RED), (5, 2, RED), (6, 2, RED)]

    def test_illegal_action_costs_nothing(self):
        game = make_game()
        before = game.board.to_list()
        for cell in [(5, 5), (0, 0), (9, 9), (20, 20)]:
            with pytest.raises(IllegalAction):
                game.act(cell)
        assert (game.turn, game.actions_left, len(game.history)) == (BLUE, 3, 0)
        assert game.board.to_list() == before

    def test_red_cannot_act_in_blue_series(self):
        game = make_game()
        with pytest.raises(IllegalAction):
            game.act((9, 8))
