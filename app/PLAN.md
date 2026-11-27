# План разработки ВП «Вирусы»

Источник требований: `docs/ТЗ.md`, `docs/Исследовательская_часть.md` (правила, таблицы 1–4),
`docs/Проектно-конструкторская_часть.md` (алгоритмы 3.2, логическая схема и условия целостности 3.3, экраны 3.4, архитектура 3.5).
Документы в `docs/` не меняются; расхождения реализации с ними собираются в `app/NOTES_FOR_DOCS.md`.

## Принятые решения

| Вопрос | Решение |
|---|---|
| Стек | Python 3.11, Flask 3, Flask-SocketIO (`async_mode="threading"`, simple-websocket), APScheduler (BackgroundScheduler), psycopg 3 + psycopg_pool; React 18 + Vite + react-router + socket.io-client; PostgreSQL 18 |
| Идентификаторы БД | английские (`users`, `games`, `rating_changes`…), значения статусов — английские коды; русские названия — в `COMMENT ON` и в `NOTES_FOR_DOCS.md` |
| Роль БД | приложение работает под `viruses_app` (владелец БД); скрипт `sql/roles.sql` создаёт роль `virus_app` (SELECT/INSERT/UPDATE/EXECUTE, без DELETE) — запускается суперпользователем по желанию |
| Развёртывание | разработка: Vite (5173) + Flask (8000); продакшн-запуск одной командой (Flask отдаёт собранный React); `deploy/nginx.conf` с HTTPS/WSS и инструкцией, без Docker |
| Карты пула | карты прототипа не используются; пул — новые сгенерированные карты разных размеров со своими названиями |
| Игра с ботом | нет (ТЗ: «игра против компьютера не предусматривается») |
| Аутентификация | серверная сессия Flask (подписанная cookie, HttpOnly, SameSite=Lax), хэш пароля `werkzeug.security` (scrypt); та же cookie авторизует Socket.IO-соединение |
| Ветки | работа в `dev`, части — в ветках `dev-*` от `dev` (worktree субагентов), слияние только в `dev`; `main` не трогается |

## Структура

```
app/
  PLAN.md, README.md, NOTES_FOR_DOCS.md
  server/
    requirements.txt, .env.example, .env (не в git)
    sql/
      schema.sql        таблицы, домены (CHECK), ключи, индексы, COMMENT ON
      triggers.sql      переходы статусов, неизменность турнира, дописывание записи, турнирные проверки, отложенный триггер изменений рейтинга
      functions.sql     create_game, start_tournament_game, finish_game, record_no_show, register/unregister, start_tournament, cancel_tournament, standings
      roles.sql         роль virus_app (запускает суперпользователь)
    viruses/
      __init__.py       create_app()
      config.py, extensions.py (socketio, scheduler), db.py (пул соединений, транзакции)
      game/             rules.py (поле, стены, допустимые клетки, результат), record.py (запись партии), clock.py,
                        mapgen.py (алгоритм Прима, p = 0,5), mapschema.py (формат и проверка схемы поля — условие 11),
                        live.py (идущая партия: серии, часы, ничья, сдача, обрыв), manager.py (реестр партий, тики, восстановление после перезапуска), events.py (Socket.IO)
      matchmaking/      очередь по карте / (случайная, размер), окно ±100 +50 каждые 10 с
      auth/, profiles/, rating/, tournaments/, admin/, maps/   — Blueprints REST API + сервисы (SQL через db.py)
      scheduler.py      старт турниров, начало туров, неявки (5 мин), таймер выбора карты (30 с)
      cli.py            flask init-db / seed / create-admin / gen-pool-maps
    tests/              unit (правила, запись, генератор, часы с поддельным временем, подбор), db (хранимые функции и триггеры в отдельной временной схеме), api + socket (тестовые клиенты Flask и Flask-SocketIO)
    tools/fake_player.py  второй игрок через python-socketio для ручной проверки
  client/
    package.json, vite.config.js (прокси /api и /socket.io на 8000)
    src/
      api/ (fetch-обёртка, ошибки), socket/ (одно соединение, хуки), auth/ (контекст пользователя, защита маршрутов)
      components/ Board (из прототипа), MapThumb, PlayerBar, MoveList, Modal, Clock, RatingChart (SVG)
      pages/ Login, Register, Play, Game, MapChoice, Replay, Profile, Rating, Watch, Tournaments, Tournament, TournamentForm, admin/{Users, Maps, Overview}
      styles/ тёмная тема «Классика» из прототипа
  deploy/nginx.conf, deploy/README.md
```

## Модель данных (физическая)

- `users(id, username varchar(32) UK, email varchar(254) UK, password_hash, role ∈ {player, admin}, rating int > 0 default 1500, blocked bool, created_at)`
- `maps(id, size smallint ∈ {10..20, 25}, name varchar(64) UK NULL, layout jsonb, kind ∈ {pool, random}, active bool)`; CHECK: pool ⇔ name задано
- `games(id, blue_id, red_id, map_id NULL, round_id NULL, status, initial_time int, increment numeric(3,1), started_at, finished_at, result, end_reason, record text)` + CHECK-условия 1–3 из 3.3.2
- `rating_changes(game_id, user_id, rating_before, rating_after)` PK (game_id, user_id)
- `tournaments(id, organizer_id, random_map_size NULL, name, description, starts_at, min_players, max_players, status)` CHECK 4 ≤ min ≤ max ≤ 16
- `tournament_maps(tournament_id, map_id)`, `participations(tournament_id, user_id, registered_at, points numeric(3,1), place)`, `rounds(id, tournament_id, number, starts_at)` UK (tournament_id, number)
- Индексы: история партий игрока (`blue_id`, `red_id` + `finished_at`), рейтинг (`rating DESC`), идущие партии (частичный по `status`), турниры по статусу/времени, партии тура.
- Схема поля (`layout`): `{"size": n, "walls": [[маска 0–15 по клеткам: 1 верх, 2 право, 4 низ, 8 лево]], "pieces": [{"cell": [r, c], "color": "blue", "kind": "cross"}]}`; стартовые крестики — в углах (0,0) синий и (n−1,n−1) красный.
- Запись партии (`record`): последовательность токенов через пробел, `C3/118.4` — постановка, `xD4/117.9` — захват; число — остаток часов игрока после действия (с, 0,1). Цвет и серия выводятся из номера действия (серии по 3). Только дописывание (триггер).

## API (кратко)

REST `/api`: `auth/register|login|logout|me`; `users/<name>` (профиль, статистика, график рейтинга, турниры), `users/<name>/games`, `me` (PATCH email/пароль); `rating`; `games/<id>` (данные для просмотра/воспроизведения), `games/live`; `maps` (пул, миниатюры), `maps/sizes`; `tournaments` (список с фильтром, создание), `tournaments/<id>` (детали, участники, туры, таблица; PATCH, cancel, register, unregister); `admin/users` (block/unblock), `admin/maps` (загрузка файла, enable/disable), `admin/tournaments`, `admin/stats`.

Socket.IO (события, JSON): клиент → `queue:join {map_id | random_size}`, `queue:leave`, `game:join {id}` (игрок или наблюдатель), `game:act {id, cell}`, `game:resign`, `game:draw_offer`, `game:draw_answer {accept}`, `mapchoice:pick {id, map_id | "random"}`; сервер → `queue:status`, `match:found {game_id}`, `game:state` (полное состояние при входе/возврате), `game:update` (изменённые клетки, новое действие, часы, допустимые клетки ходящего — только ему), `game:draw_offered`, `game:over`, `game:opponent_connection {connected, deadline}`, `mapchoice:state`, `tournament:round_started`.

## Этапы

Порядок — как в 3.1 ПКЧ: БД → доступ к данным → аутентификация → игровой модуль и генератор → подбор → профили и рейтинг → турниры и планировщик → администрирование.
«Параллельно» — независимые ветки `dev-*` в worktree с субагентами (Sonnet/Opus); интеграцию и ревью делаю я.

0. **Каркас** (я): структура `app/`, `requirements.txt`, venv, `.env.example`, клиент на Vite с перенесённым из прототипа `Board`/стилями, `CLAUDE.md`, правка `.gitignore` (CLAUDE.md коммитится, `ui/` и `prototype/` остаются игнорируемыми).
1. **База данных** (я, Opus): `schema.sql`, `triggers.sql`, `functions.sql` (Эло K = 40/20, блокировки строк по возрастанию id, круговая система методом вращения с фиктивным участником, коэффициент Бергера, неявки, переход туров, места), применение через MCP к БД `viruses`, тесты БД в отдельной схеме. *Параллельно:* 2а.
2. **Игровое ядро** — 2а (субагент): `rules.py`, `record.py`, `clock.py`, `mapgen.py`, `mapschema.py` + unit-тесты (допустимость, диагонали со стенами, конец партии по таблице 2, доигрывание серии, время, связность генерируемых карт). 2б (я): `db.py`, app factory, конфиг, CLI `init-db`, генерация пула карт и сид.
3. **REST-модули** — аутентификация и роли, профили/рейтинг/история, карты, администрирование, турниры (CRUD, регистрация) + API-тесты. *Параллельно:* 3в (субагент) — каркас клиента: роутинг, макет с меню, контекст пользователя, страницы входа/регистрации, рейтинга, профиля, списка турниров по контракту API.
4. **Реальное время** (я): `live.py` + `manager.py` (часы на сервере, тик раз в секунду, обрыв 60 с, ничья/сдача, завершение через `finish_game`, восстановление идущих партий после перезапуска), подбор соперника, наблюдатели, выбор карты турнирной партии, планировщик турниров; socket-тесты и `fake_player.py`.
5. **Клиент: игровые экраны** — Play (карты пула с миниатюрами, случайная карта + размер, ожидание с окном рейтинга), Game (раскладка «Классика» из прототипа, часы, серия, запись, ничья/сдача, индикатор соединения с отсчётом), MapChoice (30 с), Replay, Watch. *Параллельно:* турнирные страницы и админка (субагент).
6. **Наполнение и сдача**: сид — администратор, ~10 игроков с историей партий и рейтингом, пул карт, турниры во всех статусах; `deploy/nginx.conf`; `README.md` (установка, запуск, роли, тестовые учётки); `NOTES_FOR_DOCS.md` (расхождения, материалы для 3.6: структура кода, измеренная задержка обновления и время основных запросов, результаты тестов); сквозная проверка в браузере всех сценариев раздела 6 ТЗ.

## Проверка (раздел 6 ТЗ)

Регистрация/вход/права ролей; проверка действий и результат партии; часы и проигрыш по времени; возврат после обрыва и техническое поражение через 60 с; пересчёт рейтинга; расписание при чётном и нечётном числе участников, неявки и места; сохранение и пошаговое воспроизведение. Каждое — автотестом, ключевые — ещё и вручную в браузере (второй игрок — `fake_player.py` или вторая сессия).

## Открытые детали (приняты по умолчанию, можно изменить)

- Неявка обоих игроков турнирной партии: статус «не состоялась», результат «ничья», причина «неявка», 0 очков обоим (в коэффициенте Бергера не учитывается).
- Следующий тур начинается сразу после завершения всех партий предыдущего; таймауты (5 мин неявки, 30 с выбора карты, 60 с обрыва) задаются в конфиге, чтобы на защите можно было их сократить.
- Наблюдать за партиями могут только авторизованные пользователи (ТЗ: «доступ к игровым функциям только после авторизации»).
