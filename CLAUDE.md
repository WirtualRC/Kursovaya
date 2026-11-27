# ВП «Вирусы» — курсовая работа

Веб-платформа для онлайн-игры «Вирусы»: партии в реальном времени, подбор соперника, рейтинг Эло, круговые турниры.
Требования: `docs/ТЗ.md`, `docs/Исследовательская_часть.md`, `docs/Проектно-конструкторская_часть.md`. План: `app/PLAN.md`.

## Правила работы

- Работать только в ветке `dev` или в ветках `dev-*` от неё; в `main` не сливать и не коммитить.
- Папку `docs/` не менять. Расхождения реализации с документами записывать в `app/NOTES_FOR_DOCS.md`.
- `prototype/` и `ui/` — старые прототипы (в .gitignore). Из них можно брать код, но приложение целиком живёт в `app/`. Игры против бота в приложении нет.
- Язык интерфейса, комментариев и docstring — русский; идентификаторы в коде и БД — английские.
- Код чистый и простой: маленькие функции, без лишних абстракций, комментарии объясняют «почему».

## Стек и структура

- `app/server` — Python 3.11, Flask 3 + Blueprints (REST `/api`), Flask-SocketIO в режиме `threading`, APScheduler, psycopg 3 (SQL без ORM, бизнес-правила целостности — в хранимых функциях и триггерах PostgreSQL).
  - `viruses/game/` — игровое ядро без сети и БД (правила, запись партии, часы, генератор и проверка карт).
  - `sql/` — `schema.sql`, `triggers.sql`, `functions.sql` (применяются `flask --app viruses init-db`), `roles.sql` — для суперпользователя.
  - `tests/` — pytest. Тесты БД создают временную схему в базе `viruses` и удаляют её.
- `app/client` — React 18 + Vite + react-router + socket.io-client. Порт 5173, прокси `/api` и `/socket.io` на 8000.
- БД: PostgreSQL 18, база `viruses`, роль `viruses_app`; строка подключения в `app/server/.env` (`DATABASE_URL`, не в git).

## Команды

```powershell
# сервер (из app/server)
.venv\Scripts\python -m pytest
.venv\Scripts\flask --app viruses init-db     # пересоздать схему
.venv\Scripts\flask --app viruses seed        # тестовое наполнение
.venv\Scripts\python run.py                   # сервер на 8000

# клиент (из app/client)
npm install
npm run dev
npm run build
npm test
```

Второй игрок для ручной проверки — `app/server/tools/fake_player.py`; замеры — `tools/measure.py`, `tools/load_test.py`.
Тестовые учётные записи — в `app/README.md`. Контракт клиента и сервера — `app/API.md`.
