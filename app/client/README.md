# Клиент ВП «Вирусы»

React 18 + Vite 6 + react-router 6 + socket.io-client 4. Контракт с сервером — `app/API.md`.

## Запуск

```powershell
npm install
npm run dev       # http://127.0.0.1:5173, /api и /socket.io проксируются на Flask (127.0.0.1:8000)
npm run build     # сборка в dist/
npm run preview   # просмотр сборки
npm test          # тесты чистых функций (vitest)
```

Сервер должен быть запущен на порту 8000 (см. `CLAUDE.md`). Без него страницы откроются, но запросы к API будут падать.

## Структура `src/`

| Папка | Что внутри |
|---|---|
| `api/` | `http.js` — обёртка над fetch (JSON, cookie сессии, ошибка `{error}` → `ApiError` с `message` и `status`); `index.js` — функции всех REST-запросов |
| `socket/` | `SocketContext.jsx` — одно соединение Socket.IO (у гостя тоже; при входе и выходе — заново), `useSocketEvent` (подписка), `emitAck` (emit с ack → промис) |
| `challenges/` | вызовы и общее состояние экрана «Играть»: `ChallengesContext.jsx` (входящие и исходящий вызов, последнее `queue:status`, `user:active_game`), `ChallengeLayer` (карточки вызовов в углу и диалог вызова), `PlayerSearch` (поиск игрока по имени), чистые функции `challenges.js` с тестами |
| `auth/` | контекст текущего пользователя (`GET /api/auth/me`), защита маршрутов: `RequireAuth`, `RequireAdmin`, `GuestOnly` |
| `game/` | чистые функции без React: клетки и стены (`cells.js`), позиция из `layout.pieces` + `actions` (`position.js`), серии (`series.js`), часы (`clocks.js`), форматирование (`format.js`), русские подписи (`labels.js`), изменение состояния партии по событиям (`liveGame.js`); тесты — `*.test.js` |
| `hooks/` | `useLiveGame` (партия по Socket.IO), `useClocks` (плавные часы), `useReplay` (шаги по записи, клавиши ← → Home End), `useRequest` (загрузка и опрос REST), `useNow`, `useToast`, `useOffset` |
| `components/` | `Board` (поле из прототипа: стены по битовым маскам, анимации фигур), `MapThumb`, `PlayerBar`, `Clock`, `MoveList`, `ReplayNav`, `Modal`/`Confirm`, `RatingChart` (SVG), `Layout` (меню, плашки, уведомления о турах), мелкие общие элементы в `common.jsx` |
| `pages/` | экраны: вход и регистрация, «Играть», партия (`game/`: ожидание соперника, выбор карты, партия, просмотр записи), «Смотреть», рейтинг, профиль, турниры, администрирование, 404 |
| `home/` | главная страница: показ партий на поле (`ShowcaseBoard`), партии для показа `showcase.json` (создаёт `app/server/tools/make_showcase.py`) |
| `styles/` | тёмная тема «Классика» из прототипа: `theme.css` (переменные и общие элементы), `game.css` (экран партии), `pages.css` (остальные экраны), `home.css` (главная) |

## Маршруты

`/login`, `/register` — только гость; после входа — возврат на адрес из `?next=` (по умолчанию `/play`).
Открыто всем, в том числе гостю (только просмотр): `/` (главная), `/game/:id` (идущая партия, наблюдение,
ожидание соперника и выбор карты турнирной партии), `/games/:id` (запись партии), `/watch`, `/rating`,
`/users/:username`, `/tournaments`, `/tournaments/:id`. Только после входа: `/play`, `/tournaments/new`,
`/tournaments/:id/edit`, `/admin` (только администратор). Socket.IO подключается и у гостя (наблюдение).
