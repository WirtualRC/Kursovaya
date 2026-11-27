# Развёртывание за Nginx (HTTPS/WSS)

Схема — рисунок 10 ПКЧ. Браузер обращается к Nginx по HTTPS и WSS. Nginx отдаёт собранный клиент, а `/api` и `/socket.io` передаёт серверу приложений (`run.py`) на `127.0.0.1:8000`.

1. **База данных.** Установить PostgreSQL. Создать базу `viruses` и её владельца, например:

   ```sql
   CREATE ROLE viruses_app LOGIN PASSWORD '...';
   CREATE DATABASE viruses OWNER viruses_app ENCODING 'UTF8';
   ```

   При желании после шага 3 создать роль приложения без права DELETE: `psql -U postgres -d viruses -f app/server/sql/roles.sql`. Затем указать её в `DATABASE_URL`.

2. **Сервер приложений.** В папке `app/server`:

   ```bash
   python -m venv .venv
   .venv/bin/pip install -r requirements.txt     # Windows: .venv\Scripts\pip
   cp .env.example .env                          # заполнить DATABASE_URL и SECRET_KEY
   ```

   В `.env` для работы за Nginx указать `SESSION_COOKIE_SECURE=1` и `BEHIND_PROXY=1`.

3. **Схема и начальные данные:**

   ```bash
   .venv/bin/flask --app viruses init-db --yes
   .venv/bin/flask --app viruses create-admin admin admin@example.com
   ```

   Или вместо этого — тестовое наполнение: `flask --app viruses seed --yes`.

4. **Клиент.** В папке `app/client`: `npm ci && npm run build`. Собранные файлы появятся в `app/client/dist`.

5. **Запуск сервера приложений:** `.venv/bin/python run.py --host 127.0.0.1 --port 8000`. Для постоянной работы — как служба: systemd, или NSSM на Windows.

6. **Nginx.** Скопировать `nginx.conf` в конфигурацию Nginx. Заменить в нём:
   - `server_name`;
   - пути к сертификату и ключу;
   - `root` — путь к `app/client/dist`.

   Затем выполнить `nginx -t` и перезапустить Nginx. Для проверки без настоящего домена подойдёт самоподписанный сертификат:

   ```bash
   openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
     -keyout viruses.key -out viruses.crt -subj "/CN=localhost"
   ```

Без Nginx сервер приложений тоже отдаёт собранный клиент сам: достаточно `run.py` и адреса `http://127.0.0.1:8000`. Этого хватает для локальной демонстрации, но соединение тогда не защищено (HTTP).
