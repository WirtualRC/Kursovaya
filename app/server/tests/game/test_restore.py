"""Восстановление партии по записи."""

import pytest

from tests.game.helpers import FakeTime, make_game, make_layout
from viruses.game.record import append, parse_record
from viruses.game.rules import BLUE, BOTTOM, CROSS, RED, RIGHT, TIME_CONTROL, Game, IllegalAction

# Синий карман: после действия в (0, 1) у синих действий нет.
BLUE_POCKET = [(0, 0, BOTTOM), (0, 1, BOTTOM), (0, 1, RIGHT)]

# (клетка, задержка перед действием, с) — 2 полные серии и 2 действия третьей.
MOVES = [((0, 1), 5), ((1, 1), 2.5), ((2, 2), 1), ((10, 9), 7), ((9, 9), 0.5), ((8, 8), 3),
         ((3, 3), 4), ((4, 4), 1.5)]
# Синие доигрывают серию, красные отвечают серией с захватом крестика (5, 5).
CONTINUATION = [((5, 5), 2), ((7, 7), 1), ((6, 6), 0.5), ((5, 5), 3)]


def play_timed(game: Game, t: FakeTime, moves, record: str = "") -> str:
    for cell, delay in moves:
        t.t += delay
        record = append(record, game.act(cell))
    return record


def restore(record: str, now, size: int = 11, **kwargs) -> Game:
    initial, increment = TIME_CONTROL[size]
    return Game.restore(make_layout(size, **kwargs), initial, increment, parse_record(record), now)


def state(game: Game) -> tuple:
    return (game.board.to_list(), game.turn, game.actions_left, game.series, game.history, game.result,
            game.score(), game.legal_cells())


def test_state_matches_continuous_game():
    t = FakeTime()
    game = make_game(size=11, now=t)
    record = play_timed(game, t, MOVES)
    restored = restore(record, FakeTime(50_000))
    assert state(restored) == state(game)
    assert (restored.turn, restored.actions_left) == (BLUE, 1)


def test_clocks_after_restore():
    t = FakeTime()
    game = make_game(size=11, now=t)
    record = play_timed(game, t, MOVES)
    t2 = FakeTime(50_000)
    restored = restore(record, t2)
    blue_clock = game.history[-1].clock
    red_clock = game.history[5].clock
    assert restored.time_left(BLUE) == blue_clock
    assert restored.time_left(RED) == red_clock
    assert restored.clock_running(BLUE) and not restored.clock_running(RED)
    # Время простоя сервера не засчитывается: часы идут с момента восстановления.
    t2.t += 4
    assert restored.time_left(BLUE) == pytest.approx(blue_clock - 4)


def test_restored_game_continues_like_continuous():
    t = FakeTime()
    game = make_game(size=11, now=t)
    record = play_timed(game, t, MOVES)
    t2 = FakeTime(50_000)
    restored = restore(record, t2)
    # Часы непрерывной партии после последнего действия совпадают с записанными (кратны 0,1).
    play_timed(game, t, CONTINUATION)
    play_timed(restored, t2, CONTINUATION)
    assert state(restored) == state(game)
    assert [a.clock for a in restored.history] == [a.clock for a in game.history]
    assert restored.time_left(RED) == pytest.approx(game.time_left(RED))
    assert restored.time_left(BLUE) == pytest.approx(game.time_left(BLUE))
    assert restored.turn == BLUE
    assert restored.clock_running(BLUE) and not restored.clock_running(RED)


def test_restore_when_opponent_has_not_acted():
    t = FakeTime()
    game = make_game(size=11, now=t)
    record = play_timed(game, t, MOVES[:3])
    t2 = FakeTime(10)
    restored = restore(record, t2)
    assert restored.turn == RED
    assert restored.time_left(RED) == 180 and restored.clock_running(RED)
    t2.t += 30
    assert restored.time_left(RED) == pytest.approx(150)
    assert restored.time_left(BLUE) == game.time_left(BLUE)


def test_restore_empty_record():
    restored = restore("", FakeTime())
    assert restored.history == [] and restored.time_left(BLUE) == 180
    assert not restored.clock_running(BLUE) and not restored.clock_running(RED)


def test_restore_finished_by_position():
    restored = restore("B1/180.5", FakeTime(), walls=BLUE_POCKET)
    assert restored.over and restored.result.reason == "position"
    assert not restored.clock_running(BLUE) and not restored.clock_running(RED)


@pytest.mark.parametrize("record", [
    "F6/180.0",                      # недопустимая клетка
    "xB1/180.0",                     # захват в пустой клетке
    "B1/180.0 B1/180.0",             # клетка уже занята
    "B1/1.0 C1/1.0 D1/1.0 E1/1.0",   # синие не могут действовать в серии красных
])
def test_restore_illegal_record(record):
    with pytest.raises(IllegalAction):
        restore(record, FakeTime())


def test_restore_actions_after_end():
    with pytest.raises(IllegalAction):
        restore("B1/180.5 K10/180.0", FakeTime(), walls=BLUE_POCKET)


def test_restore_capture_flag_must_match():
    pieces = {(0, 1): (RED, CROSS)}
    assert restore("xB1/180.5", FakeTime(), pieces=pieces).board.at((0, 1)) == (BLUE, "square")
    with pytest.raises(IllegalAction):
        restore("B1/180.5", FakeTime(), pieces=pieces)  # в клетке крестик соперника, а записана постановка
