# Контракт API ВП «Вирусы»

REST — JSON по префиксу `/api`, авторизация — cookie сессии (`credentials: "same-origin"`).
Ошибка — HTTP-статус и тело `{"error": "Сообщение для пользователя"}`: 400 — неверные данные,
401 — не выполнен вход, 403 — нет прав, 404 — не найдено, 409 — противоречит состоянию (турнир уже начался и т. п.).
Даты — строки ISO 8601 в UTC. Время часов — секунды (float).

Socket.IO — то же происхождение, путь `/socket.io`; соединение только для вошедшего пользователя
(иначе сервер его отклоняет). Каждое событие клиента принимает ack-колбэк:
`{"ok": true, ...}` или `{"error": "сообщение"}`.

## Общие объекты

```js
User        = { id, username, email, role: "player" | "admin", rating, active_game_id: number | null }
UserRef     = { id, username, rating }
Layout      = { size, walls: number[][] /* маска клетки: 1 верх, 2 право, 4 низ, 8 лево */,
                pieces: [{ cell: [r, c], color: "blue" | "red", kind: "cross" | "square" }] }
MapInfo     = { id, name: string | null /* null у случайной */, size, kind: "pool" | "random",
                layout: Layout, initial_time, increment }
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
  id, status: "scheduled" | "map_choice" | "in_progress" | "finished" | "not_played",
  blue: UserRef, red: UserRef,          // rating — рейтинг на момент начала партии
  map: MapInfo | null,                  // null, пока карта не выбрана
  initial_time, increment,              // null, пока карта не выбрана
  actions: Action[],
  started_at, finished_at,
  result: Result | null,
  rating_changes: RatingDelta | null,   // только у завершённой партии (у неявки — null)
  tournament: { id, name, round } | null,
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
| `GET /api/users/<username>/games?limit=20&offset=0` | `{items: [{id, color, opponent: UserRef, outcome: "win"\|"loss"\|"draw", reason, map: {id, name, size}, finished_at, rating_before, rating_after /* null у неявки */, tournament: {id, name} \| null}], total}` |
| `GET /api/games/<id>` | `GameView` без live-полей — для просмотра и воспроизведения |
| `GET /api/games/live` | `[{id, blue: UserRef, red: UserRef, map: {id, name, size}, series, started_at, tournament: {id, name} \| null}]` |

### Карты
| Метод и путь | Ответ |
|---|---|
| `GET /api/maps` | активные карты пула: `MapInfo[]` (по размеру, затем названию) |
| `GET /api/maps/sizes` | `[{size, initial_time, increment}]` — допустимые размеры поля (таблица 1) |

### Турниры
| Метод и путь | Тело | Ответ |
|---|---|---|
| `GET /api/tournaments?status=registration` | фильтр необязателен | `[{id, name, organizer: {id, username}, starts_at, status, players, min_players, max_players}]` (новые сверху) |
| `POST /api/tournaments` | `{name, description, starts_at, min_players, max_players, map_ids: number[] /* ≥ 1 */, random_map_size: number \| null}` | `{id}` |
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
| Метод и путь | Тело | Ответ |
|---|---|---|
| `GET /api/admin/users?q=` | — | `[{id, username, email, role, rating, games, blocked}]` |
| `POST /api/admin/users/<id>/block`, `/unblock` | — | `{ok: true}` (себя заблокировать нельзя) |
| `GET /api/admin/maps` | — | `[{...MapInfo, active, games}]` — все карты пула |
| `POST /api/admin/maps` | `{name, layout: Layout}` (клиент читает JSON-файл схемы) | `MapInfo`; 400 с текстом ошибки проверки схемы |
| `POST /api/admin/maps/<id>/disable`, `/enable` | — | `{ok: true}` |
| `GET /api/admin/tournaments` | — | как список турниров, все статусы |
| `GET /api/admin/stats` | — | `{users, blocked_users, games_finished, games_live, tournaments: {registration, in_progress, finished, cancelled}, pool_maps}` |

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

### Сервер → клиент
| Событие | Кому | Данные |
|---|---|---|
| `queue:status` | пользователю | `{in_queue: bool, map_id?, random_size?, waiting /* с */, window /* ± рейтинга */}` — раз в секунду, пока в очереди |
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
