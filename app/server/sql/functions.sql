-- Хранимые функции: начало и завершение партий, рейтинг Эло, турниры (подразделы 3.2.4, 3.2.5 ПКЧ).
-- Ошибки бизнес-правил возбуждаются с кодом 'P0001' и русским сообщением — его показывает клиент.

-- ---------------------------------------------------------------- Вспомогательные

-- Контроль времени по размеру поля (таблица 1). В базе не хранится — это правило предметной области.
CREATE FUNCTION time_control(p_size integer, OUT initial_time integer, OUT increment numeric)
LANGUAGE sql IMMUTABLE AS $$
    SELECT t.initial_time, t.increment
    FROM (VALUES (10, 120, 0.0), (11, 180, 0.5), (12, 200, 0.5), (13, 200, 0.5),
                 (14, 240, 0.5), (15, 300, 1.0), (16, 340, 1.0), (17, 360, 1.0),
                 (18, 380, 1.0), (19, 380, 1.0), (20, 400, 2.0), (25, 500, 3.0))
         AS t (size, initial_time, increment)
    WHERE t.size = p_size
$$;

-- Ожидаемый результат игрока с рейтингом p_rating против соперника с рейтингом p_opponent.
CREATE FUNCTION expected_score(p_rating integer, p_opponent integer) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$
    SELECT 1 / (1 + power(10::numeric, (p_opponent - p_rating) / 400.0))
$$;

-- Коэффициент K: 40 для игрока, сыгравшего менее 30 рейтинговых партий, иначе 20.
CREATE FUNCTION elo_k(p_games bigint) RETURNS integer
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN p_games < 30 THEN 40 ELSE 20 END
$$;

-- K для игрока по числу его рейтинговых партий (аннулированные не считаются).
CREATE FUNCTION k_factor(p_user integer) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT elo_k(count(*))
    FROM rating_changes AS rc JOIN games AS g ON g.id = rc.game_id
    WHERE rc.user_id = p_user AND g.status = 'finished'
$$;

-- Турнирные очки игрока за партию: победа 1, ничья 0,5, поражение 0.
-- Неявка обоих игроков записывается ничьей, но очков не приносит никому.
CREATE FUNCTION player_points(p_result varchar, p_reason varchar, p_is_blue boolean) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE
        WHEN p_result = 'draw' AND p_reason = 'no_show' THEN 0
        WHEN p_result = 'draw' THEN 0.5
        WHEN (p_result = 'blue') = p_is_blue THEN 1
        ELSE 0
    END::numeric
$$;

-- ---------------------------------------------------------------- Начало партии

-- Обычная партия при подборе соперника: создаётся идущей, контроль времени — по размеру карты.
CREATE FUNCTION create_game(p_blue integer, p_red integer, p_map integer) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
    v_map  maps%ROWTYPE;
    v_time record;
    v_id   integer;
BEGIN
    SELECT * INTO v_map FROM maps WHERE id = p_map;
    -- Обычная партия — на активной карте пула или на только что сгенерированной случайной.
    IF NOT FOUND OR v_map.kind = 'custom' OR (v_map.kind = 'pool' AND NOT v_map.active) THEN
        RAISE EXCEPTION 'Карта недоступна';
    END IF;
    v_time := time_control(v_map.size);

    INSERT INTO games (blue_id, red_id, map_id, status, initial_time, increment, started_at)
    VALUES (p_blue, p_red, p_map, 'in_progress', v_time.initial_time, v_time.increment, now())
    RETURNING id INTO v_id;
    RETURN v_id;
END $$;

-- Турнирная партия после выбора карты: «выбор карты» → «идёт».
-- Карта и контроль времени устанавливаются одновременно (условие 13).
CREATE FUNCTION start_game(p_game integer, p_map integer) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    v_size smallint;
    v_time record;
BEGIN
    SELECT size INTO v_size FROM maps WHERE id = p_map;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Карта % не найдена', p_map;
    END IF;
    v_time := time_control(v_size);

    UPDATE games
    SET status = 'in_progress', map_id = p_map, started_at = now(),
        initial_time = v_time.initial_time, increment = v_time.increment
    WHERE id = p_game AND status = 'map_choice';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Партия % не ожидает выбора карты', p_game;
    END IF;
END $$;

-- ---------------------------------------------------------------- Завершение партии

-- Тур завершён — запускается следующий тур, а после последнего определяются места.
-- Строка турнира блокируется: из двух одновременно завершённых последних партий тура
-- вторая дождётся первой и увидит её результат.
CREATE FUNCTION complete_round_if_done(p_round integer) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    v_round rounds%ROWTYPE;
    v_status varchar;
BEGIN
    SELECT * INTO v_round FROM rounds WHERE id = p_round;
    SELECT status INTO v_status FROM tournaments WHERE id = v_round.tournament_id FOR UPDATE;

    IF v_status <> 'in_progress' OR EXISTS (
        SELECT 1 FROM games
        WHERE round_id = p_round AND status IN ('scheduled', 'map_choice', 'in_progress')) THEN
        RETURN;
    END IF;

    UPDATE rounds SET starts_at = now()
    WHERE tournament_id = v_round.tournament_id AND number = v_round.number + 1 AND starts_at IS NULL;

    IF NOT FOUND AND NOT EXISTS (
        SELECT 1 FROM rounds WHERE tournament_id = v_round.tournament_id AND number > v_round.number) THEN
        UPDATE participations AS p SET place = s.place
        FROM tournament_standings(v_round.tournament_id) AS s
        WHERE p.tournament_id = v_round.tournament_id AND p.user_id = s.user_id;

        UPDATE tournaments SET status = 'finished' WHERE id = v_round.tournament_id;
    END IF;
END $$;

-- Начисление турнирных очков обоим игрокам партии.
CREATE FUNCTION award_points(p_game games) RETURNS void
LANGUAGE sql AS $$
    UPDATE participations AS p
    SET points = p.points + player_points(p_game.result, p_game.end_reason, p.user_id = p_game.blue_id)
    FROM rounds AS r
    WHERE r.id = p_game.round_id
      AND p.tournament_id = r.tournament_id
      AND p.user_id IN (p_game.blue_id, p_game.red_id)
$$;

-- Завершение партии и пересчёт рейтинга по Эло (рисунок 7). Всё — в одной транзакции вызывающего.
-- Возвращает рейтинги игроков до и после партии.
CREATE FUNCTION finish_game(p_game integer, p_result varchar, p_reason varchar)
RETURNS TABLE (player_id integer, old_rating integer, new_rating integer)
LANGUAGE plpgsql AS $$
DECLARE
    v_game       games%ROWTYPE;
    v_blue       integer;
    v_red        integer;
    v_blue_score numeric;
    v_blue_new   integer;
    v_red_new    integer;
BEGIN
    SELECT * INTO v_game FROM games WHERE id = p_game FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Партия % не найдена', p_game;
    END IF;
    IF v_game.status <> 'in_progress' THEN
        RAISE EXCEPTION 'Партия % не идёт', p_game;
    END IF;

    -- Игроки блокируются в порядке возрастания id: одновременное завершение
    -- двух партий с общим игроком не приводит к взаимной блокировке.
    PERFORM 1 FROM users WHERE id IN (v_game.blue_id, v_game.red_id) ORDER BY id FOR UPDATE;
    SELECT rating INTO v_blue FROM users WHERE id = v_game.blue_id;
    SELECT rating INTO v_red  FROM users WHERE id = v_game.red_id;

    v_blue_score := player_points(p_result, p_reason, true);
    -- K считается до вставки записей этой партии.
    v_blue_new := greatest(1, v_blue + round(k_factor(v_game.blue_id)
                                             * (v_blue_score - expected_score(v_blue, v_red))));
    v_red_new  := greatest(1, v_red + round(k_factor(v_game.red_id)
                                            * ((1 - v_blue_score) - expected_score(v_red, v_blue))));

    UPDATE games
    SET status = 'finished', result = p_result, end_reason = p_reason, finished_at = now()
    WHERE id = p_game
    RETURNING * INTO v_game;

    INSERT INTO rating_changes (game_id, user_id, rating_before, rating_after)
    VALUES (p_game, v_game.blue_id, v_blue, v_blue_new),
           (p_game, v_game.red_id,  v_red,  v_red_new);
    UPDATE users SET rating = v_blue_new WHERE id = v_game.blue_id;
    UPDATE users SET rating = v_red_new  WHERE id = v_game.red_id;

    IF v_game.round_id IS NOT NULL THEN
        PERFORM award_points(v_game);
        PERFORM complete_round_if_done(v_game.round_id);
    END IF;

    RETURN QUERY VALUES (v_game.blue_id, v_blue, v_blue_new),
                        (v_game.red_id,  v_red,  v_red_new);
END $$;

-- Фиксация неявки: партия не состоялась, не явившемуся — поражение, рейтинг не меняется.
-- Если не явились оба — ничья без очков.
CREATE FUNCTION record_no_show(p_game integer, p_blue_absent boolean, p_red_absent boolean) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    v_game games%ROWTYPE;
BEGIN
    IF NOT (p_blue_absent OR p_red_absent) THEN
        RAISE EXCEPTION 'Неявка без отсутствующих игроков';
    END IF;

    UPDATE games
    SET status = 'not_played', end_reason = 'no_show', finished_at = now(),
        result = CASE WHEN p_blue_absent AND p_red_absent THEN 'draw'
                      WHEN p_blue_absent THEN 'red'
                      ELSE 'blue' END
    WHERE id = p_game AND status = 'scheduled'
    RETURNING * INTO v_game;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Партия % не запланирована', p_game;
    END IF;

    PERFORM award_points(v_game);
    PERFORM complete_round_if_done(v_game.round_id);
END $$;

-- ---------------------------------------------------------------- Турниры

-- Турнирная таблица: места по очкам, при равенстве — по коэффициенту Бергера
-- (сумма очков побеждённых соперников и половины очков соперников, сыгравших вничью).
CREATE FUNCTION tournament_standings(p_tournament integer)
RETURNS TABLE (user_id integer, username varchar, points numeric, berger numeric, place integer)
LANGUAGE sql STABLE AS $$
    WITH results AS (
        SELECT g.blue_id AS player, g.red_id AS opponent,
               player_points(g.result, g.end_reason, true) AS score
        FROM games AS g JOIN rounds AS r ON r.id = g.round_id
        WHERE r.tournament_id = p_tournament AND g.status IN ('finished', 'not_played')
        UNION ALL
        SELECT g.red_id, g.blue_id, player_points(g.result, g.end_reason, false)
        FROM games AS g JOIN rounds AS r ON r.id = g.round_id
        WHERE r.tournament_id = p_tournament AND g.status IN ('finished', 'not_played')
    ),
    berger AS (
        SELECT p.user_id, coalesce(sum(res.score * opp.points), 0) AS value
        FROM participations AS p
        LEFT JOIN results AS res ON res.player = p.user_id
        LEFT JOIN participations AS opp
               ON opp.tournament_id = p.tournament_id AND opp.user_id = res.opponent
        WHERE p.tournament_id = p_tournament
        GROUP BY p.user_id
    )
    SELECT p.user_id, u.username, p.points, b.value,
           (rank() OVER (ORDER BY p.points DESC, b.value DESC))::integer
    FROM participations AS p
    JOIN users  AS u ON u.id = p.user_id
    JOIN berger AS b ON b.user_id = p.user_id
    WHERE p.tournament_id = p_tournament
    ORDER BY 5, u.username
$$;

-- Запуск турнира в назначенное время (рисунок 6): расписание по круговой системе
-- методом вращения. Если участников меньше минимума — турнир отменяется (возвращает false).
CREATE FUNCTION start_tournament(p_tournament integer) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
    v_tournament tournaments%ROWTYPE;
    v_players    integer[];
    v_n          integer;
    v_round      integer;
    v_blue       integer;
    v_red        integer;
BEGIN
    SELECT * INTO v_tournament FROM tournaments WHERE id = p_tournament FOR UPDATE;
    IF v_tournament.status <> 'registration' THEN
        RAISE EXCEPTION 'Турнир % не в статусе регистрации', p_tournament;
    END IF;

    -- Участники по кругу в случайном порядке.
    SELECT array_agg(user_id ORDER BY random()) INTO v_players
    FROM participations WHERE tournament_id = p_tournament;
    v_n := coalesce(cardinality(v_players), 0);

    IF v_n < v_tournament.min_players THEN
        UPDATE tournaments SET status = 'cancelled' WHERE id = p_tournament;
        RETURN false;
    END IF;

    -- При нечётном числе добавляется фиктивный участник (NULL): его соперник свободен в туре.
    IF v_n % 2 = 1 THEN
        v_players := array_append(v_players, NULL);
        v_n := v_n + 1;
    END IF;

    UPDATE tournaments SET status = 'in_progress' WHERE id = p_tournament;

    FOR v_number IN 1 .. v_n - 1 LOOP
        INSERT INTO rounds (tournament_id, number, starts_at)
        VALUES (p_tournament, v_number, CASE WHEN v_number = 1 THEN now() END)
        RETURNING id INTO v_round;

        -- i-й участник играет с (n + 1 − i)-м; цвета назначаются случайно.
        FOR i IN 1 .. v_n / 2 LOOP
            v_blue := v_players[i];
            v_red  := v_players[v_n + 1 - i];
            IF v_blue IS NOT NULL AND v_red IS NOT NULL THEN
                IF random() < 0.5 THEN
                    SELECT v_red, v_blue INTO v_blue, v_red;
                END IF;
                INSERT INTO games (blue_id, red_id, round_id, status)
                VALUES (v_blue, v_red, v_round, 'scheduled');
            END IF;
        END LOOP;

        -- Все, кроме первого, сдвигаются по кругу на одну позицию.
        v_players := v_players[1:1] || v_players[v_n:v_n] || v_players[2:v_n - 1];
    END LOOP;
    RETURN true;
END $$;

-- Регистрация на турнир (условие 10): строка турнира блокируется, поэтому
-- одновременные регистрации не превысят максимум.
CREATE FUNCTION register_participant(p_tournament integer, p_user integer) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    v_tournament tournaments%ROWTYPE;
BEGIN
    SELECT * INTO v_tournament FROM tournaments WHERE id = p_tournament FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Турнир не найден';
    END IF;
    IF v_tournament.status <> 'registration' THEN
        RAISE EXCEPTION 'Регистрация на турнир закрыта';
    END IF;
    IF EXISTS (SELECT 1 FROM participations WHERE tournament_id = p_tournament AND user_id = p_user) THEN
        RAISE EXCEPTION 'Вы уже зарегистрированы на этот турнир';
    END IF;
    IF (SELECT count(*) FROM participations WHERE tournament_id = p_tournament) >= v_tournament.max_players THEN
        RAISE EXCEPTION 'Мест на турнире не осталось';
    END IF;

    INSERT INTO participations (tournament_id, user_id) VALUES (p_tournament, p_user);
END $$;

-- Отмена регистрации до начала турнира — единственное удаление строк в системе.
-- Выполняется с правами владельца функции: у роли приложения нет права DELETE.
CREATE FUNCTION unregister_participant(p_tournament integer, p_user integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
    v_status varchar;
BEGIN
    SELECT status INTO v_status FROM tournaments WHERE id = p_tournament FOR UPDATE;
    IF v_status IS DISTINCT FROM 'registration' THEN
        RAISE EXCEPTION 'Отменить регистрацию можно только до начала турнира';
    END IF;
    DELETE FROM participations WHERE tournament_id = p_tournament AND user_id = p_user;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Вы не зарегистрированы на этот турнир';
    END IF;
END $$;

-- Замена набора карт турнира (только до начала): активные карты пула и собственные карты организатора.
CREATE FUNCTION set_tournament_maps(p_tournament integer, p_maps integer[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $$
DECLARE
    v_organizer integer;
BEGIN
    SELECT organizer_id INTO v_organizer FROM tournaments WHERE id = p_tournament;
    IF EXISTS (SELECT 1 FROM unnest(p_maps) AS m (id)
               WHERE NOT EXISTS (SELECT 1 FROM maps
                                 WHERE maps.id = m.id
                                   AND ((kind = 'pool' AND active)
                                        OR (kind = 'custom' AND author_id = v_organizer)))) THEN
        RAISE EXCEPTION 'В набор турнира входят только активные карты пула и собственные карты организатора';
    END IF;

    DELETE FROM tournament_maps
    WHERE tournament_id = p_tournament AND map_id <> ALL (p_maps);
    INSERT INTO tournament_maps (tournament_id, map_id)
    SELECT DISTINCT p_tournament, m FROM unnest(p_maps) AS m
    ON CONFLICT DO NOTHING;
END $$;

-- ---------------------------------------------------------------- Аннулирование партий

-- Полный пересчёт рейтинга Эло по всем рейтинговым партиям в хронологическом порядке,
-- как будто аннулированных партий не было. Записи об изменении рейтинга сохраняются:
-- у аннулированной партии «рейтинг после» равен «рейтингу до».
CREATE FUNCTION recalculate_ratings() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    v_game     record;
    v_blue     record;
    v_red      record;
    v_score    numeric;
    v_blue_new integer;
    v_red_new  integer;
BEGIN
    -- Все пользователи блокируются в порядке id — как в finish_game, без взаимных блокировок.
    PERFORM 1 FROM users ORDER BY id FOR UPDATE;

    DROP TABLE IF EXISTS elo_state;
    CREATE TEMP TABLE elo_state (user_id integer PRIMARY KEY, rating integer, games integer) ON COMMIT DROP;
    INSERT INTO elo_state SELECT id, 1500, 0 FROM users;

    FOR v_game IN
        SELECT g.id, g.blue_id, g.red_id, g.result, g.end_reason, g.status
        FROM games AS g
        WHERE EXISTS (SELECT 1 FROM rating_changes AS rc WHERE rc.game_id = g.id)
        ORDER BY g.finished_at, g.id
    LOOP
        SELECT * INTO v_blue FROM elo_state WHERE user_id = v_game.blue_id;
        SELECT * INTO v_red  FROM elo_state WHERE user_id = v_game.red_id;

        IF v_game.status = 'annulled' THEN
            v_blue_new := v_blue.rating;
            v_red_new  := v_red.rating;
        ELSE
            v_score    := player_points(v_game.result, v_game.end_reason, true);
            v_blue_new := greatest(1, v_blue.rating + round(elo_k(v_blue.games)
                                     * (v_score - expected_score(v_blue.rating, v_red.rating))));
            v_red_new  := greatest(1, v_red.rating + round(elo_k(v_red.games)
                                     * ((1 - v_score) - expected_score(v_red.rating, v_blue.rating))));
            UPDATE elo_state SET games = games + 1 WHERE user_id IN (v_game.blue_id, v_game.red_id);
        END IF;

        UPDATE rating_changes SET rating_before = v_blue.rating, rating_after = v_blue_new
        WHERE game_id = v_game.id AND user_id = v_game.blue_id;
        UPDATE rating_changes SET rating_before = v_red.rating, rating_after = v_red_new
        WHERE game_id = v_game.id AND user_id = v_game.red_id;
        UPDATE elo_state SET rating = v_blue_new WHERE user_id = v_game.blue_id;
        UPDATE elo_state SET rating = v_red_new  WHERE user_id = v_game.red_id;
    END LOOP;

    UPDATE users AS u SET rating = e.rating
    FROM elo_state AS e
    WHERE e.user_id = u.id AND u.rating <> e.rating;
END $$;

-- Пересчёт очков участников по партиям турнира, а у завершённого турнира — и мест.
CREATE FUNCTION recalculate_tournament(p_tournament integer) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE participations AS p
    SET points = coalesce((
        SELECT sum(player_points(g.result, g.end_reason, g.blue_id = p.user_id))
        FROM games AS g JOIN rounds AS r ON r.id = g.round_id
        WHERE r.tournament_id = p.tournament_id
          AND p.user_id IN (g.blue_id, g.red_id)
          AND g.status IN ('finished', 'not_played')), 0)
    WHERE p.tournament_id = p_tournament;

    IF (SELECT status FROM tournaments WHERE id = p_tournament) = 'finished' THEN
        UPDATE participations AS p SET place = s.place
        FROM tournament_standings(p_tournament) AS s
        WHERE p.tournament_id = p_tournament AND p.user_id = s.user_id;
    END IF;
END $$;

-- Аннулирование завершённой или несостоявшейся партии администратором:
-- рейтинги пересчитываются полностью, у турнирной партии — очки и места турнира.
CREATE FUNCTION annul_game(p_game integer, p_reason varchar) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    v_game       games%ROWTYPE;
    v_tournament integer;
BEGIN
    IF coalesce(btrim(p_reason), '') = '' THEN
        RAISE EXCEPTION 'Укажите причину аннулирования';
    END IF;

    SELECT * INTO v_game FROM games WHERE id = p_game FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Партия % не найдена', p_game;
    END IF;
    IF v_game.status NOT IN ('finished', 'not_played') THEN
        RAISE EXCEPTION 'Аннулировать можно только завершённую или несостоявшуюся партию';
    END IF;

    UPDATE games SET status = 'annulled', annul_reason = btrim(p_reason) WHERE id = p_game;

    IF EXISTS (SELECT 1 FROM rating_changes WHERE game_id = p_game) THEN
        PERFORM recalculate_ratings();
    END IF;

    IF v_game.round_id IS NOT NULL THEN
        SELECT tournament_id INTO v_tournament FROM rounds WHERE id = v_game.round_id;
        PERFORM 1 FROM tournaments WHERE id = v_tournament FOR UPDATE;
        PERFORM recalculate_tournament(v_tournament);
    END IF;
END $$;
