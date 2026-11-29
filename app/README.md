# ВП «Вирусы» — веб-платформа для онлайн-игры «Вирусы»

Курсовая работа по дисциплине «Модели данных». Платформа даёт:

- партии двух игроков в реальном времени с проверкой правил и игровыми часами;
- подбор соперника по рейтингу (основной режим — случайная карта) и вызовы конкретным игрокам;
- рейтинг Эло, аннулирование партий администратором с полным пересчётом рейтинга;
- круговые турниры с автоматическим расписанием, в том числе на собственных картах организатора (визуальный редактор карт);
- наблюдение за партиями и пошаговое воспроизведение сыгранных партий — в том числе для гостей;
- главная страница с анимацией показательных партий и панель администратора с таблицами (фильтры, сортировка, страницы).

| Часть | Технологии | Папка |
|---|---|---|
| Сервер | Python 3.11, Flask 3, Flask-SocketIO (threading), APScheduler, psycopg 3 | `server/` |
| База данных | PostgreSQL 18: таблицы, ограничения, триггеры, хранимые функции на PL/pgSQL | `server/sql/` |
| Клиент | React 18, Vite, react-router, socket.io-client | `client/` |
| Развёртывание | Nginx (HTTPS/WSS) | `deploy/` |

Документы: [PLAN.md](PLAN.md) — план разработки, [API.md](API.md) — контракт REST и Socket.IO, [NOTES_FOR_DOCS.md](NOTES_FOR_DOCS.md) — расхождения с записками и материалы для раздела 3.6.

## Установка

Нужны Python 3.11+, Node.js 20+ и PostgreSQL с базой `viruses` (её владелец — роль приложения).

```powershell
cd app\server
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
copy .env.example .env        # указать DATABASE_URL и SECRET_KEY
.venv\Scripts\flask --app viruses seed --yes    # схема БД + тестовое наполнение

cd ..\client
npm install
```

Чтобы получить пустую базу с одним администратором, вместо `seed` выполните:

```powershell
.venv\Scripts\flask --app viruses init-db --yes
.venv\Scripts\flask --app viruses create-admin admin admin@example.com
```

## Запуск

Режим разработки: два процесса, интерфейс открывается на http://127.0.0.1:5173.

```powershell
cd app\server; .venv\Scripts\python run.py     # сервер на 8000
cd app\client; npm run dev                      # клиент на 5173, /api и /socket.io проксируются на 8000
```

Одним процессом: сначала `npm run build` в `app/client`, затем `python run.py`; приложение откроется на http://127.0.0.1:8000. Развёртывание за Nginx с HTTPS описано в [deploy/README.md](deploy/README.md).

## Тестовые учётные записи (после `seed`)

| Роль | Имя | Пароль |
|---|---|---|
| Администратор | `admin` | `admin123` |
| Игроки | `virus_hunter`, `petri_dish`, `microbe`, `bacillus`, `spore`, `mutant`, `phage`, `amoeba`, `plasmid`, `lab_rat` | `player123` |
| Заблокированный | `troll` | `player123` |

Сыграть партию в одиночку можно со «вторым игроком» — он встаёт в очередь от имени тестового игрока и делает случайные допустимые действия:

```powershell
cd app\server
.venv\Scripts\python tools\fake_player.py --user petri_dish --random-size 10
```

После этого в браузере войдите под другим игроком и выберите на экране «Играть» случайную карту 10 × 10. Вместо случайной карты можно указать карту пула: `--map <id>`. Открыть конкретную партию: `--join <id>`.

Для демонстрации время ожидания можно сократить в `.env`: `RECONNECT_TIMEOUT` (возвращение после обрыва, 60 с), `NO_SHOW_TIMEOUT` (неявка на турнирную партию, 300 с), `MAP_CHOICE_TIMEOUT` (выбор карты, 30 с), `CHALLENGE_TTL` (срок вызова, 60 с), `OFFLINE_GRACE` (сколько ждать вернувшегося после перезагрузки страницы, прежде чем отменить его поиск и вызовы, 5 с).

## Тесты и замеры

```powershell
cd app\server
.venv\Scripts\python -m pytest                  # 276 тестов: правила, БД, REST, Socket.IO
.venv\Scripts\python tools\measure.py           # задержка обновления и время запросов (сервер запущен)
.venv\Scripts\python tools\load_test.py         # 50 одновременных партий на временной схеме БД
cd ..\client
npm test                                        # 75 тестов клиентских функций
```

Тесты базы данных работают в отдельной временной схеме базы `viruses` и не трогают основные данные.

## Структура

```
app/
  server/
    run.py                 запуск сервера (REST + Socket.IO + планировщик)
    sql/                   schema.sql, triggers.sql, functions.sql, roles.sql
    viruses/
      game/                правила, часы, запись партии, генератор и проверка карт (без сети и БД)
      auth/ profiles/ games/ maps/ tournaments/ admin/   REST-модули (routes.py + service.py)
      realtime/            идущие партии, подбор соперника, турнирный планировщик, события Socket.IO
      db.py                слой доступа к данным
      seed.py, cli.py      наполнение БД и команды flask
    tests/                 game/, db/, api/
    tools/                 fake_player.py, measure.py, load_test.py, make_showcase.py (партии для анимации главной)
  client/                  React-приложение (см. client/README.md)
  deploy/                  nginx.conf и инструкция
```
