# Контракт API ВП «Вирусы»

REST — JSON по префиксу `/api`, авторизация — cookie сессии (`credentials: "same-origin"`).
Ошибка — HTTP-статус и тело `{"error": "Сообщение для пользователя"}`: 400 — неверные данные,
401 — не выполнен вход, 403 — нет прав, 404 — не найдено, 409 — противоречит состоянию (турнир уже начался и т. п.).
Даты — строки ISO 8601 в UTC. Время часов — секунды (float).

Socket.IO — то же происхождение, путь `/socket.io`. Гость (без входа) тоже подключается, но ему доступны
только `game:join` и `game:leave` (наблюдение за партией); остальные события отвечают `{"error": "Войдите в систему"}`.
Каждое событие клиента принимает ack-колбэк: `{"ok": true, ...}` или `{"error": "сообщение"}`.

**Гостю доступно (только чтение):** главная страница (`/api/home`), рейтинг, профили и история партий,
просмотр сыгранных партий, список идущих партий и наблюдение за ними, список и страницы турниров, пул карт.
Остальное требует входа (401).

## Общие объекты

```js
User        = { id, username, email, role: "player" | "admin", rating, active_game_id: number | null }
UserRef     = { id, username, rating }
Layout      = { size, walls: number[][] /* маска клетки: 1 верх, 2 право, 4 низ, 8 лево */,
                pieces: [{ cell: [r, c], color: "blue" | "red", kind: "cross" | "square" }] }
MapInfo     = { id, name: string | null /* null у случайной */, size,
                kind: "pool" | "random" | "custom" /* custom — собственная карта организатора турнира */,
                layout: Layout, initial_time, increment, author_id: number | null /* только у custom */ }
Action      = { n /* с 1 */, series, color, cell: [r, c], kind: "place" | "capture", clock /* остаток часов после действия */ }
Result      = { winner: "blue" | "red" | null /* ничья */,
                reason: "position" | "timeout" | "resign" | "agreement" | "technical" | "no_show" }
RatingDelta = { blue: { before, after }, red: { before, after } }
Clocks      = { blue: { left, running }, red: { left, running } }
```

Позиция на поле не передаётся: клиент строит её из `layout.pieces` и `actions`
(постановка — крестик цвета `color`, захват — квадрат цвета `color`). Стартовые крестики уже есть в `layout.pieces`.
Клетки в записи: столбец — буква из `ABCDEFGHJKLMNOPQRSTUVWXYZ` (без I), строка — `r + 1`; захват — «×» перед клеткой.

```js
GameView = {
  id, status: "scheduled" | "map_choice" | "in_progress" | "finished" | "not_played" | "annulled",
  blue: UserRef, red: UserRef,          // rating — рейтинг на момент начала партии
  map: MapInfo | null,                  // null, пока карта не выбрана
  initial_time, increment,              // null, пока карта не выбрана
  actions: Action[],
  started_at, finished_at,
  result: Result | null,
  rating_changes: RatingDelta | null,   // только у завершённой партии (у неявки — null)
  tournament: { id, name, round } | null,
  annul_reason: string | null,          // только у аннулированной партии (result сохраняет исходный итог)
  // только в событии game:state (идущая партия):
  turn: "blue" | "red", series, actions_left, clocks: Clocks,
  you: "blue" | "red" | null,           // null — наблюдатель
  connection: { blue: { connected, deadline }, red: { connected, deadline } }, // deadline — ISO, когда наступит техническое поражение
  draw_offer: "blue" | "red" | null,
  // только для запланированной турнирной партии:
  no_show_deadline: string | undefined  // ISO, когда неявившемуся засчитают поражение
}
```

## REST

### Аутентификация
| Метод и путь | Тело | Ответ |
|---|---|---|
| `POST /api/auth/register` | `{username, email, password}` | `User` (сразу выполнен вход). Имя 3–32 символа: буквы, цифры, `_`; пароль от 6 символов |
| `POST /api/auth/login` | `{login, password}` — login: имя или email | `User`; заблокированному — 403 |
| `POST /api/auth/logout` | — | `{ok: true}` |
| `GET /api/auth/me` | — | `{user: User | null}` |
| `PATCH /api/auth/me` | `{current_password, email?, new_password?}` | `User` |

### Профили, рейтинг, партии
| Метод и путь | Ответ |
|---|---|
| `GET /api/rating?limit=50&offset=0` | `{items: [{place, id, username, rating, games}], total}` — только незаблокированные игроки |
| `GET /api/users/<username>` | `{id, username, rating, place, email? /* только себе */, blocked, stats: {games, wins, losses, draws}, rating_history: [{game_id, at, rating}] /* по возрастанию времени, первая точка — 1500 */, tournaments: [{id, name, status, starts_at, points, place}]}` |
| `GET /api/users/<username>/games?limit=20&offset=0` | `{items: [{id, color, opponent: UserRef, outcome: "win"\|"loss"\|"draw", reason, map: {id, name, size}, finished_at, rating_before, rating_after /* null у неявки */, tournament: {id, name} \| null, annulled: bool, annul_reason}], total}` — в статистике и графике рейтинга аннулированные партии не учитываются |
| `GET /api/users/search?q=` | `[{id, username, rating, online}]` — до 10 игроков (кроме себя и заблокированных), сначала те, кто в сети; нужен вход |
| `GET /api/home` | `{stats: {players, games_finished, games_live, tournaments_open, online}, live: /* как /api/games/live, до 3 */, tournaments: [{id, name, starts_at, status, max_players, players}] /* до 3 */, top: [{id, username, rating}] /* до 5 */}` |
| `GET /api/games/<id>` | `GameView` без live-полей — для просмотра и воспроизведения |
| `GET /api/games/live` | `[{id, blue: UserRef, red: UserRef, map: {id, name, size}, series, started_at, tournament: {id, name} \| null}]` |

### Карты
| Метод и путь | Ответ |
|---|---|
| `GET /api/maps` | активные карты пула: `MapInfo[]` (по размеру, затем названию) |
| `GET /api/maps/sizes` | `[{size, initial_time, increment}]` — допустимые размеры поля (таблица 1) |
| `POST /api/maps/generate` | тело `{size, removal? /* доля убираемых стен 0..1, по умолчанию 0,5 */}` → `{layout: Layout}` — заготовка для редактора, в базе не сохраняется |
| `GET /api/maps/mine` | собственные карты пользователя: `MapInfo[]` |
| `POST /api/maps/custom` | тело `{name, layout}` → `MapInfo` (201); 400 — схема не прошла проверку (текст ошибки), 409 — такое название у автора уже есть |

### Турниры
| Метод и путь | Тело | Ответ |
|---|---|---|
| `GET /api/tournaments?status=registration` | фильтр необязателен | `[{id, name, organizer: {id, username}, starts_at, status, players, min_players, max_players}]` (новые сверху) |
| `POST /api/tournaments` | `{name, description, starts_at, min_players, max_players, map_ids: number[] /* ≥ 1: активные карты пула и собственные карты организатора */, random_map_size: number \| null}` | `{id}` |
| `GET /api/tournaments/<id>` | — | см. ниже |
| `PATCH /api/tournaments/<id>` | те же поля, что при создании (организатор, до начала) | `{ok: true}` |
| `POST /api/tournaments/<id>/cancel` | — | `{ok: true}` — организатор до начала, администратор в любом незавершённом статусе |
| `POST /api/tournaments/<id>/register` | — | `{ok: true}` |
| `POST /api/tournaments/<id>/unregister` | — | `{ok: true}` |

```js
TournamentDetails = {
  id, name, description, starts_at, status, min_players, max_players, random_map_size,
  organizer: { id, username },
  maps: MapInfo[],
  participants: [{ id, username, rating, registered_at }],
  rounds: [{ number, starts_at /* null — не начался */, bye: { id, username } | null,
             games: [{ id, status, blue: {id, username}, red: {id, username}, result: Result | null, map: {id, name, size} | null }] }],
  standings: [{ id, username, points, berger, place }],   // пусто до начала
  is_registered, can_edit /* организатор, статус регистрации */, can_cancel
}
```

### Администрирование (только role = admin)

Таблицы постраничные: параметры `sort`, `order` (`asc` | `desc`), `limit` (до 200, по умолчанию 50), `offset`
и фильтры; ответ — `{items, total, limit, offset}`. Неизвестное поле сортировки — 400.

| Метод и путь | Фильтры / тело | Сортировка (`sort`) | Строка `items` |
|---|---|---|---|
| `GET /api/admin/users` | `q` (имя или email), `role` (`player`/`admin`), `blocked` (`true`/`false`) | `id, username, email, role, rating, games, last_game_at, blocked` | `{id, username, email, role, rating, blocked, games, last_game_at, tournaments}` |
| `POST /api/admin/users/<id>/block`, `/unblock` | — | | `{ok}`; себя — 400 |
| `POST /api/admin/users/<id>/role` | `{role}` | | `{ok}`; свою роль — 400 |
| `GET /api/admin/games` | `q` (имя любого игрока), `status`, `reason`, `kind` (`ordinary`/`tournament`), `map_id`, `size`, `tournament_id`, `from`, `to` (даты `YYYY-MM-DD`) | `id, started_at, finished_at, actions, status, map, blue, red` | `{id, status, result, end_reason, annul_reason, started_at, finished_at, in_tournament, actions, blue: {id, username}, red, map: {id, name, size, kind} \| null, tournament: {id, name, round} \| null}` |
| `POST /api/admin/games/<id>/annul` | `{reason}` (обязательна, до 200 символов) | | `{ok}`; только `finished`/`not_played`, иначе 409. Рейтинги всех игроков пересчитываются заново, у турнирной партии — очки и места |
| `GET /api/admin/maps` | `kind` (`pool` по умолчанию, `custom`, `random`), `q` (название или автор), `size`, `active` | `id, name, size, games, tournaments, active, author` | `{...MapInfo, active, games, tournaments, author: {id, username} \| null}` |
| `POST /api/admin/maps` | `{name, layout}` | | `MapInfo` (карта пула); 400 — ошибка проверки схемы |
| `POST /api/admin/maps/<id>/disable`, `/enable` | — | | `{ok}` (только карты пула) |
| `GET /api/admin/tournaments` | `q` (название или организатор), `status` | `id, name, starts_at, status, players, organizer` | `{id, name, starts_at, status, min_players, max_players, random_map_size, organizer: {id, username}, players, games}` |
| `GET /api/admin/rating-changes` | `q` (имя), `game_id`, `annulled` (`true`/`false`) | `at, delta, rating_after, user, game_id` | `{game_id, user: {id, username}, opponent: {id, username}, rating_before, rating_after, delta, at, annulled}` |
| `GET /api/admin/stats` | — | | `{users, blocked_users, admins, online, games_finished, games_live, games_annulled, games_not_played, pool_maps, custom_maps, random_maps, tournaments: {registration, in_progress, finished, cancelled}, games_by_day: [{day, games}] /* 30 дней */, end_reasons: [{reason, count}]}` |

## Socket.IO

### Клиент → сервер
| Событие | Данные | Ack |
|---|---|---|
| `queue:join` | `{map_id}` или `{random_size}` | `{ok}`; ошибка, если уже есть идущая партия или пользователь в очереди |
| `queue:leave` | `{}` | `{ok}` |
| `game:join` | `{id}` | `{ok}`; затем сервер шлёт этому сокету `game:state` (и `mapchoice:state`, если идёт выбор карты). Для участника турнирной партии это и есть «явка» |
| `game:leave` | `{id}` | `{ok}` |
| `game:act` | `{id, cell: [r, c]}` | `{ok}` или `{error}` («Сюда действовать нельзя», «Сейчас не ваша очередь») |
| `game:resign` | `{id}` | `{ok}` |
| `game:draw_offer` | `{id}` | `{ok}` |
| `game:draw_answer` | `{id, accept: bool}` | `{ok}` |
| `mapchoice:pick` | `{id, map_id: number \| null /* null — случайная карта */}` | `{ok}` |
| `challenge:send` | `{username, map_id}` или `{username, random_size}` | `{ok, challenge: Challenge}`; ошибки: игрок не найден / не в сети / играет, вызов себя, у вас уже есть вызов, есть незавершённая партия |
| `challenge:cancel` | `{id}` — отправитель | `{ok}` |
| `challenge:decline` | `{id}` — вызванный | `{ok}` |
| `challenge:accept` | `{id}` — вызванный | `{ok, game_id}`; обоим приходит `match:found` |
| `challenge:list` | `{}` | `{ok, incoming: Challenge[], outgoing: Challenge[]}` — вызвать при подключении сокета |

```js
Challenge = { id, from: UserRef, to: UserRef, map: {id, name, size} | null /* null — случайная карта */,
              random_size: number | null, expires_at /* ISO; вызов живёт 60 с */ }
```

Принятый вызов — обычная рейтинговая партия, цвета назначаются случайно.

### Сервер → клиент
| Событие | Кому | Данные |
|---|---|---|
| `queue:status` | пользователю | `{in_queue: bool, map_id?, random_size?, waiting /* с */, window /* ± рейтинга */, error?}` — раз в секунду, пока в очереди, и сразу при подключении нового сокета |
| `user:active_game` | игрокам партии | `{game_id: number \| null}` — партия началась (вернуться в неё) или закончилась |
| `challenge:incoming` | вызванному | `Challenge` |
| `challenge:closed` | обоим | `{id, reason: "accepted" \| "declined" \| "cancelled" \| "expired" \| "offline" \| "failed", game_id: number \| null}` |
| `match:found` | обоим игрокам | `{game_id}` |
| `game:state` | сокету при входе; всем в партии при её старте после выбора карты | `GameView` с live-полями |
| `game:update` | всем в партии | `{id, action: Action, turn, series, actions_left, clocks}` |
| `game:legal` | игроку, чья очередь | `{id, cells: [[r, c]]}` — после каждого `game:state`/`game:update` |
| `game:over` | всем в партии | `{id, result: Result, rating_changes: RatingDelta \| null, clocks}` |
| `game:draw_offered` | всем в партии | `{id, by: "blue" \| "red"}` |
| `game:draw_declined` | всем в партии | `{id, by}` |
| `game:connection` | всем в партии | `{id, color, connected, deadline}` |
| `mapchoice:state` | обоим игрокам | `{id, deadline, maps: MapInfo[], random_map_size: number \| null, you, picked: {blue: bool, red: bool}, your_pick: number \| null \| undefined}` |
| `tournament:round_started` | участникам тура | `{tournament_id, tournament_name, round, game_id \| null /* null — свободен */}` |
