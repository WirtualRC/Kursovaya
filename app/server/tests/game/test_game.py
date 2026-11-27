"""Окончание партии (таблица 2), часы, сдача, ничья и техническое поражение."""

import pytest

from tests.game.helpers import FakeTime, make_game, play
from viruses.game.rules import (BLUE, BOTTOM, CROSS, LEFT, RED, RIGHT, SQUARE, TOP, Game, IllegalAction,
                                Result)

# Карман: у красного крестика (9, 9) единственная доступная клетка — (9, 8).
RED_POCKET = [(9, 9, TOP), (9, 8, TOP)]
# Синий угол (0, 0) с единственной доступной клеткой (0, 1), дальше стены.
BLUE_POCKET = [(0, 0, BOTTOM), (0, 1, BOTTOM), (0, 1, RIGHT)]
# Красный крестик окружён синими квадратами — у красных нет действий.
RED_SURROUNDED = {(9, 8): (BLUE, SQUARE), (8, 9): (BLUE, SQUARE), (8, 8): (BLUE, SQUARE)}


class TestEndByPosition:
    def test_mover_without_actions_ends_immediately_draw(self):
        game = make_game(walls=BLUE_POCKET)
        game.act((0, 1))
        # Синих 2, красных 1, но действия остались только у красных: ничья.
        assert game.result == Result(None, "position")
        assert len(game.history) == 1 and game.over
        assert game.legal_cells() == set()

    def test_mover_without_actions_opponent_wins(self):
        game = make_game(walls=BLUE_POCKET, pieces={(5, c): (RED, SQUARE) for c in range(4)})
        game.act((0, 1))
        assert game.result == Result(RED, "position")

    def test_opponent_blocked_mover_finishes_series(self):
        game = make_game(walls=RED_POCKET, pieces={(9, 7): (BLUE, CROSS)})
        game.act((9, 8))
        game.act((9, 9))  # захват последнего красного крестика — у красных нет действий
        assert not game.over
        assert (game.turn, game.actions_left) == (BLUE, 1)
        game.act((0, 1))
        assert game.result == Result(BLUE, "position")
        assert not game.clock_running(BLUE) and not game.clock_running(RED)

    def test_nobody_has_actions_count_decides(self):
        walls = RED_POCKET + [(0, 0, RIGHT), (0, 0, BOTTOM), (9, 7, TOP), (9, 7, LEFT)]
        game = make_game(walls=walls, pieces={(9, 7): (BLUE, CROSS)})
        assert game.legal_cells() == {(9, 8)}
        game.act((9, 8))
        assert not game.over
        game.act((9, 9))  # теперь действий нет ни у кого
        assert game.result == Result(BLUE, "position")

    def test_nobody_has_actions_equal_is_draw(self):
        walls = [(0, 0, RIGHT), (0, 0, BOTTOM), (9, 9, LEFT), (9, 9, TOP)]
        game = make_game(walls=walls)
        assert game.result == Result(None, "position")

    def test_nobody_has_actions_red_wins(self):
        walls = [(0, 0, RIGHT), (0, 0, BOTTOM), (9, 9, LEFT), (9, 9, TOP)]
        game = make_game(walls=walls, pieces={(5, 5): (RED, SQUARE)})
        assert game.result == Result(RED, "position")

    def test_blocked_at_start(self):
        game = make_game(pieces=RED_SURROUNDED)
        assert game.result == Result(BLUE, "position")  # 4 : 1, действия только у синих
        assert game.history == []

    def test_no_actions_does_not_win_with_more_pieces(self):
        pieces = dict(RED_SURROUNDED)
        pieces.update({(5, c): (RED, SQUARE) for c in range(5)})
        game = make_game(pieces=pieces)
        # Красных 6, синих 4, но заперты красные: ничья.
        assert game.result == Result(None, "position")

    def test_act_after_end_raises(self):
        game = make_game(pieces=RED_SURROUNDED)
        with pytest.raises(IllegalAction):
            game.act((0, 1))


class TestClock:
    def test_clock_starts_after_first_action_and_switches(self):
        t = FakeTime()
        game = make_game(size=11, now=t)  # 3:00 + 0,5 с
        t.t += 50
        assert game.time_left(BLUE) == 180 and not game.clock_running(BLUE)
        action = game.act((0, 1))
        assert action.clock == 180.5
        assert game.time_left(BLUE) == 180.5 and game.clock_running(BLUE)
        t.t += 10
        play(game, (0, 2))
        t.t += 2
        last = game.act((0, 3))
        assert last.clock == pytest.approx(169.5)  # 180 + 3·0,5 − 12
        assert game.time_left(BLUE) == pytest.approx(169.5)
        assert game.clock_running(RED) and not game.clock_running(BLUE)
        t.t += 20
        assert game.time_left(BLUE) == pytest.approx(169.5)
        assert game.time_left(RED) == pytest.approx(160)

    def test_action_clock_rounded(self):
        t = FakeTime()
        game = make_game(size=12, now=t)
        game.act((0, 1))
        t.t += 1.23456
        assert game.act((0, 2)).clock == 199.8  # 200 + 2·0,5 − 1,23456 = 199,765…

    def test_timeout_on_action(self):
        t = FakeTime()
        game = make_game(now=t)
        play(game, (0, 1), (0, 2), (0, 3))
        t.t += 121
        with pytest.raises(IllegalAction):
            game.act((9, 8))
        assert game.result == Result(BLUE, "timeout")
        assert game.time_left(RED) == 0

    def test_timeout_mid_series_by_check(self):
        t = FakeTime()
        game = make_game(now=t)
        game.act((0, 1))
        t.t = 1000 + 119.5
        assert game.check_timeout() is False
        t.t = 1000 + 120
        assert game.check_timeout() is True
        assert game.result == Result(RED, "timeout")
        assert game.check_timeout() is False

    def test_no_timeout_before_first_action(self):
        t = FakeTime()
        game = make_game(now=t)
        t.t += 10_000
        assert game.check_timeout() is False
        game.act((0, 1))
        assert not game.over


class TestOtherEndings:
    def test_resign(self):
        game = make_game()
        game.resign(BLUE)
        assert game.result == Result(RED, "resign")
        with pytest.raises(IllegalAction):
            game.resign(RED)

    def test_agree_draw(self):
        game = make_game()
        game.act((0, 1))
        game.agree_draw()
        assert game.result == Result(None, "agreement")
        assert not game.clock_running(BLUE)
        with pytest.raises(IllegalAction):
            game.agree_draw()

    def test_forfeit(self):
        game = make_game()
        game.forfeit(RED)
        assert game.result == Result(BLUE, "technical")
        with pytest.raises(IllegalAction):
            game.act((0, 1))

    def test_unknown_color(self):
        with pytest.raises(ValueError):
            make_game().resign("green")

    def test_stopped_clock_after_end(self):
        t = FakeTime()
        game = make_game(now=t)
        game.act((0, 1))
        t.t += 5
        game.resign(RED)
        t.t += 50
        assert game.time_left(BLUE) == pytest.approx(115)


def test_game_constructor_uses_given_time_control():
    from tests.game.helpers import make_layout
    game = Game(make_layout(), 60, 2, FakeTime())
    assert game.time_left(BLUE) == 60
    assert game.act((0, 1)).clock == 62
