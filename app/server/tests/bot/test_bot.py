"""Партии против бота crossfish: только память сервера, база данных не нужна."""

from __future__ import annotations

import random

import pytest

from viruses.bot import engine as eng
from viruses.bot import manager as mgr
from viruses.errors import Conflict, Forbidden, NotFound
from viruses.game.mapgen import generate_layout
from viruses.game.rules import COLORS, SIZES, Game, Layout

pytestmark = pytest.mark.skipif(not eng.available(), reason="движок crossfish не установлен")


class Sent:
    """Поддельная отправка Socket.IO: запоминает события."""

    def __init__(self):
        self.events: list[tuple[str, dict, str]] = []

    def __call__(self, event, data, to):
        self.events.append((event, data, to))

    def names(self):
        return [e[0] for e in self.events]


@pytest.fixture
def bots(monkeypatch):
    monkeypatch.setattr(mgr, "MIN_ACTION_SECONDS", 0)
    monkeypatch.setitem(eng.LEVELS, "easy", ("лёгкий", 20))
    sent = Sent()

    def run_now(fn, *args):
        # Ход бота — сразу в этом потоке; фоновую проверку часов тесты вызывают сами.
        if fn.__name__ != "_tick_loop":
            fn(*args)

    b = mgr.BotGames(emit=sent, start_task=run_now)
    b.sent = sent
    return b


def test_rules_match_engine():
    """Допустимые клетки, конец партии и победитель у правил сайта и у движка совпадают."""
    import crossfish

    for seed in range(40):
        rng = random.Random(seed)
        layout = Layout.from_dict(generate_layout(rng.choice(SIZES), rng.uniform(0.1, 0.9), rng))
        game, cmap = Game(layout, 1e9, 0), eng.engine_map(layout)
        pos = crossfish.Position(cmap)
        while not game.over:
            rebuilt = eng.engine_position(cmap, game)
            for color in COLORS:
                assert set(map(tuple, rebuilt.legal_moves(color))) == game.board.legal_cells(color)
            cell = rng.choice(sorted(game.legal_cells()))
            game.act(cell)
            pos.play(cell)
            assert pos.is_over() == game.over
        assert pos.winner() == game.result.winner


def test_bot_replies_with_a_series(bots):
    bg = bots.create(1, 10, "easy", "blue", use_net=False)
    assert bg.game.turn == "blue" and bg.game.history == []
    for _ in range(3):
        bots.act(1, bg.id, sorted(bg.game.legal_cells())[0])
    # Бот сразу ответил своей серией из трёх действий, очередь снова у человека.
    assert len(bg.game.history) == 6
    assert [a.color for a in bg.game.history[3:]] == ["red"] * 3
    assert bg.game.turn == "blue" and not bg.thinking
    assert bg.win_prob is not None
    assert bots.sent.names().count("bot:update") == 6
    assert bots.sent.names()[-1] == "bot:legal"


def test_bot_moves_first_when_it_is_blue(bots):
    bg = bots.create(1, 10, "easy", "red", use_net=False)
    assert [a.color for a in bg.game.history] == ["blue"] * 3
    assert bg.game.turn == "red"


def test_state_looks_like_game_view(bots):
    bg = bots.create(1, 12, "easy", "blue", use_net=False)
    s = bg.state()
    assert s["you"] == "blue" and s["status"] == "in_progress"
    assert s["red"]["bot"] and s["red"]["username"] == mgr.BOT_NAME
    assert s["map"]["size"] == 12 and s["map"]["layout"]["size"] == 12
    assert s["rating_changes"] is None and s["bot"]["level"] == "easy"


def test_only_owner_can_act(bots):
    bg = bots.create(1, 10, "easy", "blue", use_net=False)
    with pytest.raises(Forbidden):
        bots.act(2, bg.id, sorted(bg.game.legal_cells())[0])
    with pytest.raises(NotFound):
        bots.act(1, 999, (0, 1))


def test_illegal_cell_and_wrong_turn(bots):
    bg = bots.create(1, 10, "easy", "blue", use_net=False)
    with pytest.raises(Conflict):
        bots.act(1, bg.id, (9, 9))  # красный крестик
    bg2 = bots.create(1, 10, "easy", "red", use_net=False)
    bg2.thinking = True  # бот «думает»: человек не может ходить за него
    bg2.game._turn = "blue"
    with pytest.raises(Conflict):
        bots.act(1, bg2.id, sorted(bg2.game.legal_cells())[0])


def test_resign_and_new_game_replaces_old(bots):
    bg = bots.create(1, 10, "easy", "blue", use_net=False)
    bots.resign(1, bg.id)
    assert bg.game.result.winner == "red" and bg.game.result.reason == "resign"
    assert bots.sent.names()[-1] == "bot:over"

    first = bots.create(1, 10, "easy", "blue", use_net=False)
    second = bots.create(1, 10, "easy", "blue", use_net=False)
    assert first.game.result.reason == "resign"  # старая партия засчитана как сдача
    assert bots.active_game(1) == second.id


def test_no_time_limit(bots):
    """Часов нет: сколько бы ни думал человек, партия не кончается по времени."""
    now = [0.0]
    bots.now = lambda: now[0]
    bg = bots.create(1, 10, "easy", "blue", use_net=False)
    bg.game._clocks["blue"].now = bg.game._clocks["red"].now = lambda: now[0]
    bots.act(1, bg.id, sorted(bg.game.legal_cells())[0])
    now[0] += 10 * 24 * 3600  # десять суток раздумий
    bots.tick()
    assert not bg.game.over
    bots.act(1, bg.id, sorted(bg.game.legal_cells())[0])
    assert len(bg.game.history) == 2
    s = bg.state()
    assert s["clocks"] is None and s["initial_time"] is None
    assert all(a["clock"] is None for a in s["actions"])


def test_finished_game_is_removed_later(bots):
    now = [0.0]
    bots.now = lambda: now[0]
    bg = bots.create(1, 10, "easy", "blue", use_net=False)
    bots.resign(1, bg.id)
    now[0] += mgr.KEEP_FINISHED_SECONDS - 1
    bots.tick()
    assert bots.get(1, bg.id) is bg
    now[0] += 2
    bots.tick()
    with pytest.raises(NotFound):
        bots.get(1, bg.id)


def test_bad_parameters(bots):
    from viruses.errors import AppError

    for args in [(9, "easy", "blue"), (10, "god", "blue"), (10, "easy", "green")]:
        with pytest.raises(AppError):
            bots.create(1, *args)
