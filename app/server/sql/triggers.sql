-- Триггеры условий семантической целостности (подраздел 3.3.2 ПКЧ, условия 4–8).

-- ---------------------------------------------------------------- 4) Статусы партии (таблица 4)

CREATE FUNCTION games_check_status() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        -- Обычная партия создаётся идущей, турнирная — запланированной.
        IF NOT ((NEW.round_id IS NULL AND NEW.status = 'in_progress')
                OR (NEW.round_id IS NOT NULL AND NEW.status = 'scheduled')) THEN
            RAISE EXCEPTION 'Партия не может быть создана в статусе %', NEW.status;
        END IF;
        RETURN NEW;
    END IF;

    IF OLD.status = 'annulled' THEN
        RAISE EXCEPTION 'Партия % аннулирована и не изменяется', OLD.id;
    END IF;

    -- Завершённую или несостоявшуюся партию можно только аннулировать, остальное в ней не меняется.
    IF OLD.status IN ('finished', 'not_played') THEN
        IF NEW.status <> 'annulled'
           OR (NEW.map_id, NEW.initial_time, NEW.increment, NEW.started_at, NEW.finished_at,
               NEW.result, NEW.end_reason, NEW.record)
              IS DISTINCT FROM
              (OLD.map_id, OLD.initial_time, OLD.increment, OLD.started_at, OLD.finished_at,
               OLD.result, OLD.end_reason, OLD.record) THEN
            RAISE EXCEPTION 'Партия % уже завершена и не изменяется', OLD.id;
        END IF;
    END IF;

    IF NEW.status <> OLD.status AND NOT (
           (OLD.status = 'scheduled'   AND NEW.status IN ('map_choice', 'not_played'))
        OR (OLD.status = 'map_choice'  AND NEW.status = 'in_progress')
        OR (OLD.status = 'in_progress' AND NEW.status = 'finished')
        OR (OLD.status IN ('finished', 'not_played') AND NEW.status = 'annulled')) THEN
        RAISE EXCEPTION 'Недопустимый переход статуса партии: % → %', OLD.status, NEW.status;
    END IF;

    IF NEW.blue_id <> OLD.blue_id OR NEW.red_id <> OLD.red_id
       OR NEW.round_id IS DISTINCT FROM OLD.round_id THEN
        RAISE EXCEPTION 'Игроков и тур партии менять нельзя';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER games_status
    BEFORE INSERT OR UPDATE ON games
    FOR EACH ROW EXECUTE FUNCTION games_check_status();

-- ---------------------------------------------------------------- 5) Запись партии только дополняется

CREATE FUNCTION games_check_record_append() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT starts_with(NEW.record, OLD.record) THEN
        RAISE EXCEPTION 'Запись партии % можно только дополнять', OLD.id;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER games_record_append
    BEFORE UPDATE OF record ON games
    FOR EACH ROW
    WHEN (NEW.record IS DISTINCT FROM OLD.record)
    EXECUTE FUNCTION games_check_record_append();

-- ---------------------------------------------------------------- 6) Игроки турнирной партии

CREATE FUNCTION games_check_tournament_players() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_tournament integer;
BEGIN
    SELECT tournament_id INTO v_tournament FROM rounds WHERE id = NEW.round_id;

    IF (SELECT count(*) FROM participations
        WHERE tournament_id = v_tournament AND user_id IN (NEW.blue_id, NEW.red_id)) <> 2 THEN
        RAISE EXCEPTION 'Оба игрока турнирной партии должны быть участниками турнира';
    END IF;

    IF EXISTS (SELECT 1 FROM games
               WHERE round_id = NEW.round_id AND id <> NEW.id
                 AND (blue_id IN (NEW.blue_id, NEW.red_id) OR red_id IN (NEW.blue_id, NEW.red_id))) THEN
        RAISE EXCEPTION 'Игрок участвует в туре не более чем в одной партии';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER games_tournament_players
    BEFORE INSERT ON games
    FOR EACH ROW
    WHEN (NEW.round_id IS NOT NULL)
    EXECUTE FUNCTION games_check_tournament_players();

-- ---------------------------------------------------------------- 7) Карта турнирной партии

CREATE FUNCTION games_check_tournament_map() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_tournament tournaments%ROWTYPE;
    v_map        maps%ROWTYPE;
BEGIN
    SELECT t.* INTO v_tournament
    FROM tournaments AS t JOIN rounds AS r ON r.tournament_id = t.id
    WHERE r.id = NEW.round_id;
    SELECT * INTO v_map FROM maps WHERE id = NEW.map_id;

    IF NOT (EXISTS (SELECT 1 FROM tournament_maps
                    WHERE tournament_id = v_tournament.id AND map_id = NEW.map_id)
            OR (v_map.kind = 'random' AND v_map.size = v_tournament.random_map_size)) THEN
        RAISE EXCEPTION 'Карта % не входит в набор турнира и не является случайной картой его размера', NEW.map_id;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER games_tournament_map
    BEFORE UPDATE OF map_id ON games
    FOR EACH ROW
    WHEN (NEW.round_id IS NOT NULL AND NEW.map_id IS NOT NULL
          AND NEW.map_id IS DISTINCT FROM OLD.map_id)
    EXECUTE FUNCTION games_check_tournament_map();

-- ---------------------------------------------------------------- 4) Статусы и параметры турнира (таблица 3)

CREATE FUNCTION tournaments_check_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'registration' THEN
            RAISE EXCEPTION 'Турнир создаётся в статусе регистрации';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW.status <> OLD.status AND NOT (
           (OLD.status = 'registration' AND NEW.status IN ('in_progress', 'cancelled'))
        OR (OLD.status = 'in_progress'  AND NEW.status IN ('finished', 'cancelled'))) THEN
        RAISE EXCEPTION 'Недопустимый переход статуса турнира: % → %', OLD.status, NEW.status;
    END IF;

    -- Параметры турнира меняются только до его начала.
    IF (NEW.organizer_id, NEW.random_map_size, NEW.name, NEW.description,
        NEW.starts_at, NEW.min_players, NEW.max_players)
       IS DISTINCT FROM
       (OLD.organizer_id, OLD.random_map_size, OLD.name, OLD.description,
        OLD.starts_at, OLD.min_players, OLD.max_players) THEN
        IF OLD.status <> 'registration' THEN
            RAISE EXCEPTION 'Параметры турнира можно менять только до его начала';
        END IF;
        IF NEW.organizer_id <> OLD.organizer_id THEN
            RAISE EXCEPTION 'Организатора турнира менять нельзя';
        END IF;
        IF NEW.max_players < (SELECT count(*) FROM participations WHERE tournament_id = NEW.id) THEN
            RAISE EXCEPTION 'Участников уже больше, чем новый максимум';
        END IF;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER tournaments_update
    BEFORE INSERT OR UPDATE ON tournaments
    FOR EACH ROW EXECUTE FUNCTION tournaments_check_update();

-- Набор карт — тоже параметр турнира.
CREATE FUNCTION tournament_maps_check_status() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_tournament integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.tournament_id ELSE NEW.tournament_id END;
BEGIN
    IF (SELECT status FROM tournaments WHERE id = v_tournament) <> 'registration' THEN
        RAISE EXCEPTION 'Набор карт можно менять только до начала турнира';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER tournament_maps_status
    BEFORE INSERT OR UPDATE OR DELETE ON tournament_maps
    FOR EACH ROW EXECUTE FUNCTION tournament_maps_check_status();

-- ---------------------------------------------------------------- 8) Две записи об изменении рейтинга или ни одной

CREATE FUNCTION rating_changes_check_pair() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_game    games%ROWTYPE;
    v_total   integer;
    v_players integer;
BEGIN
    IF TG_OP = 'DELETE' THEN
        SELECT * INTO v_game FROM games WHERE id = OLD.game_id;
    ELSE
        SELECT * INTO v_game FROM games WHERE id = NEW.game_id;
    END IF;

    SELECT count(*), count(*) FILTER (WHERE user_id IN (v_game.blue_id, v_game.red_id))
    INTO v_total, v_players
    FROM rating_changes WHERE game_id = v_game.id;

    IF v_total = 0 THEN
        RETURN NULL;
    END IF;
    IF v_total <> 2 OR v_players <> 2 THEN
        RAISE EXCEPTION 'У партии % должно быть две записи об изменении рейтинга — по одной для каждого игрока', v_game.id;
    END IF;
    IF v_game.status NOT IN ('finished', 'annulled') THEN
        RAISE EXCEPTION 'Изменения рейтинга есть только у завершённой партии (партия %)', v_game.id;
    END IF;
    RETURN NULL;
END $$;

-- Проверяется при фиксации транзакции: обе записи вставляются в одной транзакции.
CREATE CONSTRAINT TRIGGER rating_changes_pair
    AFTER INSERT OR UPDATE OR DELETE ON rating_changes
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION rating_changes_check_pair();
