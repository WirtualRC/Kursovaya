"""Игровой модуль через Socket.IO: действия, часы, ничья и сдача, обрыв соединения, наблюдатели, подбор."""

import pytest

from viruses.games.service import load_game_row
from viruses.realtime import init_realtime

from .conftest import events, received


@pytest.fixture
def match(rt, clock, make_user, pool_map, sock):
    """Партия alice (синие) против bob (красные), оба открыли её в браузере."""
    alice, bob = make_user("alice"), make_user("bob")
    live = rt.games.create_game(alice["id"], bob["id"], pool_map())
    blue, red = sock("alice"), sock("bob")
    for client in (blue, red):
        assert client.emit("game:join", {"id": live.id}, callback=True) == {"ok": True}
    return live, blue, red


def legal_cell(client, game_id):
    legal = events(client, "game:legal")
    assert legal, "игрок не получил допустимые клетки"
    return legal[-1]["cells"][0]


def play_series(live, client):
    for _ in range(3):
        cell = [list(c) for c in sorted(live.game.legal_cells())][0]
        assert client.emit("game:act", {"id": live.id, "cell": cell}, callback=True) == {"ok": True}


def test_join_sends_state_and_legal_to_player_on_turn(match):
    live, blue, red = match
    got = received(blue)
    state = got["game:state"][0]
    assert state["you"] == "blue" and state["turn"] == "blue" and state["actions_left"] == 3
    assert state["map"]["size"] == 10 and state["initial_time"] == 120
    assert got["game:legal"][0]["cells"]
    assert "game:legal" not in received(red)


def test_action_is_broadcast_and_recorded(match, db):
    live, blue, red = match
    cell = legal_cell(blue, live.id)
    assert blue.emit("game:act", {"id": live.id, "cell": cell}, callback=True) == {"ok": True}
    update = events(red, "game:update")[0]
    assert update["action"]["cell"] == cell and update["action"]["kind"] == "place"
    assert update["actions_left"] == 2
    assert db.scalar("SELECT record FROM games WHERE id = %s", (live.id,)).startswith("")
    assert len(db.scalar("SELECT record FROM games WHERE id = %s", (live.id,)).split()) == 1


def test_illegal_action_and_wrong_turn(match):
    live, blue, red = match
    assert red.emit("game:act", {"id": live.id, "cell": [9, 8]}, callback=True) == {"error": "Сейчас не ваша очередь"}
    assert blue.emit("game:act", {"id": live.id, "cell": [5, 5]}, callback=True) == {"error": "Сюда действовать нельзя"}
    assert live.game.actions_left == 3


def test_series_passes_turn(match):
    live, blue, red = match
    play_series(live, blue)
    assert live.game.turn == "red"
    assert events(red, "game:legal")[-1]["cells"]


def test_resign_finishes_and_updates_rating(match, db):
    live, blue, red = match
    assert red.emit("game:resign", {"id": live.id}, callback=True) == {"ok": True}
    over = events(blue, "game:over")[0]
    assert over["result"] == {"winner": "blue", "reason": "resign"}
    assert over["rating_changes"]["blue"] == {"before": 1500, "after": 1520}
    row = db.fetch_one("SELECT status, result, end_reason FROM games WHERE id = %s", (live.id,))
    assert row == {"status": "finished", "result": "blue", "end_reason": "resign"}


def test_draw_offer_decline_and_accept(match, db):
    live, blue, red = match
    assert blue.emit("game:draw_offer", {"id": live.id}, callback=True) == {"ok": True}
    assert events(red, "game:draw_offered")[0]["by"] == "blue"
    assert blue.emit("game:draw_answer", {"id": live.id, "accept": True}, callback=True)["error"]
    assert red.emit("game:draw_answer", {"id": live.id, "accept": False}, callback=True) == {"ok": True}
    assert events(blue, "game:draw_declined")
    red.emit("game:draw_offer", {"id": live.id}, callback=True)
    assert blue.emit("game:draw_answer", {"id": live.id, "accept": True}, callback=True) == {"ok": True}
    assert db.scalar("SELECT end_reason FROM games WHERE id = %s", (live.id,)) == "agreement"


def test_clock_timeout_loses(match, rt, clock, db):
    live, blue, red = match
    play_series(live, blue)  # часы пошли; теперь идут у красных
    clock.advance(121)
    rt.games.tick()
    over = events(blue, "game:over")[0]
    assert over["result"] == {"winner": "blue", "reason": "timeout"}
    assert db.scalar("SELECT status FROM games WHERE id = %s", (live.id,)) == "finished"


def test_clocks_stand_before_first_action(match, rt, clock):
    live, blue, red = match
    clock.advance(500)
    rt.games.tick()
    assert not live.game.over


def test_disconnect_and_return_in_time(match, rt, clock, sock):
    live, blue, red = match
    red.disconnect()
    conn = events(blue, "game:connection")[-1]
    assert conn["color"] == "red" and conn["connected"] is False and conn["deadline"]
    clock.advance(50)
    rt.games.tick()
    red2 = sock("bob")
    red2.emit("game:join", {"id": live.id}, callback=True)
    assert events(blue, "game:connection")[-1]["connected"] is True
    clock.advance(30)
    rt.games.tick()
    assert not live.game.over
    assert received(red2)["game:state"][0]["you"] == "red"


def test_technical_loss_after_60_seconds(match, rt, clock, db):
    live, blue, red = match
    red.disconnect()
    clock.advance(61)
    rt.games.tick()
    assert events(blue, "game:over")[0]["result"] == {"winner": "blue", "reason": "technical"}
    assert db.scalar("SELECT end_reason FROM games WHERE id = %s", (live.id,)) == "technical"


def test_spectator_sees_updates_without_legal_cells(match, make_user, sock):
    live, blue, red = match
    make_user("watcher")
    watcher = sock("watcher")
    watcher.emit("game:join", {"id": live.id}, callback=True)
    state = received(watcher)["game:state"][0]
    assert state["you"] is None
    assert watcher.emit("game:act", {"id": live.id, "cell": [0, 1]}, callback=True)["error"]
    play_series(live, blue)
    got = received(watcher)
    assert len(got["game:update"]) == 3 and "game:legal" not in got


def test_restore_after_restart(match, app, clock, db):
    live, blue, red = match
    play_series(live, blue)
    clock.advance(10)
    first_red = sorted(live.game.legal_cells())[0]
    red.emit("game:act", {"id": live.id, "cell": list(first_red)}, callback=True)

    # «Перезапуск»: новый менеджер восстанавливает партию из записи в базе.
    fresh = init_realtime(app)
    fresh.games.now = clock
    fresh.games.load_active()
    restored = fresh.games.get(live.id)
    assert restored.game.board.to_list() == live.game.board.to_list()
    assert (restored.game.turn, restored.game.actions_left) == ("red", 2)
    # Простой сервера не засчитывается: часы красных продолжают с записанного остатка.
    clock.advance(100)
    assert restored.game.time_left("red") == pytest.approx(live.game.history[-1].clock - 100, abs=0.11)


def test_finished_game_join_returns_db_view(match, sock, db):
    live, blue, red = match
    red.emit("game:resign", {"id": live.id}, callback=True)
    late = sock("alice")
    late.emit("game:join", {"id": live.id}, callback=True)
    state = received(late)["game:state"][0]
    assert state["status"] == "finished" and state["result"]["reason"] == "resign"
    assert state["rating_changes"]["red"]["after"] == 1480


# ---------------------------------------------------------------- подбор соперника

def test_matchmaking_by_map_and_window(rt, clock, make_user, pool_map, sock, db):
    map_id = pool_map()
    make_user("aaa", 1500), make_user("bbb", 1700), make_user("ccc", 1560)
    a, b, c = sock("aaa"), sock("bbb"), sock("ccc")
    assert a.emit("queue:join", {"map_id": map_id}, callback=True) == {"ok": True}
    assert b.emit("queue:join", {"map_id": map_id}, callback=True) == {"ok": True}
    rt.matchmaker.tick()
    got = received(a)
    assert "match:found" not in got  # разница 200 > окна 100
    status = got["queue:status"][-1]
    assert status["in_queue"] and status["window"] == 100

    clock.advance(20)  # окно a: 100 + 2·50 = 200
    c.emit("queue:join", {"map_id": map_id}, callback=True)
    rt.matchmaker.tick()
    # Для a ближе c (разница 60), чем b (200).
    game_id = events(a, "match:found")[0]["game_id"]
    assert events(c, "match:found")[0]["game_id"] == game_id
    players = db.fetch_one("SELECT blue_id, red_id FROM games WHERE id = %s", (game_id,))
    assert {players["blue_id"], players["red_id"]} == {1, 3}
    assert rt.matchmaker.is_queued(2)


def test_random_map_mode_generates_and_saves_map(rt, make_user, sock, db):
    make_user("aaa"), make_user("bbb")
    a, b = sock("aaa"), sock("bbb")
    a.emit("queue:join", {"random_size": 12}, callback=True)
    b.emit("queue:join", {"random_size": 12}, callback=True)
    rt.matchmaker.tick()
    game_id = events(a, "match:found")[0]["game_id"]
    row = load_game_row(db, game_id)
    assert row["map_kind"] == "random" and row["map_size"] == 12 and row["initial_time"] == 200


def test_queue_rules(rt, make_user, pool_map, sock, db):
    map_id = pool_map()
    make_user("aaa")
    a = sock("aaa")
    assert a.emit("queue:join", {}, callback=True)["error"]
    assert a.emit("queue:join", {"random_size": 21}, callback=True)["error"]
    assert a.emit("queue:join", {"map_id": map_id}, callback=True) == {"ok": True}
    assert a.emit("queue:join", {"map_id": map_id}, callback=True)["error"] == "Вы уже ищете соперника"
    a.disconnect()
    assert not rt.matchmaker.is_queued(1)


def test_cannot_queue_with_unfinished_game(match, sock, pool_map):
    live, blue, red = match
    assert blue.emit("queue:join", {"map_id": live.row["map_id"]}, callback=True)["error"] == \
        "У вас есть незавершённая партия"


def test_action_declines_opponents_draw_offer(match):
    live, blue, red = match
    red.emit("game:draw_offer", {"id": live.id}, callback=True)
    play_series(live, blue)
    assert events(red, "game:draw_declined")[0]["by"] == "blue"
    assert live.draw_offer is None
