-- Роль сервера приложений (рисунок 10 ПКЧ): чтение, вставка, изменение и вызов функций, без DELETE.
-- Запускается суперпользователем после `flask --app viruses init-db`, например:
--   psql -U postgres -d viruses -f sql/roles.sql
-- Затем в app/server/.env указать DATABASE_URL с ролью virus_app.
-- Единственное удаление — отмену регистрации на турнир — выполняют функции
-- unregister_participant и set_tournament_maps (SECURITY DEFINER, права владельца схемы).

CREATE ROLE virus_app LOGIN PASSWORD 'change-me';

GRANT CONNECT ON DATABASE viruses TO virus_app;
GRANT USAGE ON SCHEMA public TO virus_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO virus_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO virus_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO virus_app;
