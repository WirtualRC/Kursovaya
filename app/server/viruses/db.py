"""Слой доступа к данным: пул соединений psycopg, транзакции и вызовы SQL.

Каждый вызов `fetch_*` / `execute` — отдельная транзакция. Несколько запросов,
которые должны выполниться атомарно, объединяются через `with db.transaction() as tx`.
Ошибки бизнес-правил из хранимых функций и триггеров (RAISE EXCEPTION, код P0001)
превращаются в `Conflict` с исходным русским сообщением.
"""

from __future__ import annotations

from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .errors import Conflict

SQL_DIR = Path(__file__).resolve().parent.parent / "sql"
SCHEMA_SCRIPTS = ("schema.sql", "triggers.sql", "functions.sql")


class Transaction:
    """Запросы внутри одной транзакции."""

    def __init__(self, conn: psycopg.Connection):
        self.conn = conn

    def fetch_all(self, query: str, params: Any = None) -> list[dict]:
        return self.conn.execute(query, params).fetchall()

    def fetch_one(self, query: str, params: Any = None) -> dict | None:
        return self.conn.execute(query, params).fetchone()

    def scalar(self, query: str, params: Any = None) -> Any:
        row = self.conn.execute(query, params).fetchone()
        return None if row is None else next(iter(row.values()))

    def execute(self, query: str, params: Any = None) -> int:
        """Выполнить изменение; возвращает число затронутых строк."""
        return self.conn.execute(query, params).rowcount


class Database:
    def __init__(self, url: str, schema: str = "public", max_size: int = 10):
        self.schema = schema
        self.pool = ConnectionPool(
            url,
            min_size=1,
            max_size=max_size,
            kwargs={"row_factory": dict_row, "options": f"-c search_path={schema} -c timezone=UTC"},
            open=True,
        )

    def close(self) -> None:
        self.pool.close()

    @contextmanager
    def transaction(self) -> Iterator[Transaction]:
        with self.pool.connection() as conn:
            try:
                with conn.transaction():
                    yield Transaction(conn)
            except psycopg.errors.RaiseException as exc:
                raise Conflict(exc.diag.message_primary or "Ошибка базы данных") from exc

    def fetch_all(self, query: str, params: Any = None) -> list[dict]:
        with self.transaction() as tx:
            return tx.fetch_all(query, params)

    def fetch_one(self, query: str, params: Any = None) -> dict | None:
        with self.transaction() as tx:
            return tx.fetch_one(query, params)

    def scalar(self, query: str, params: Any = None) -> Any:
        with self.transaction() as tx:
            return tx.scalar(query, params)

    def execute(self, query: str, params: Any = None) -> int:
        with self.transaction() as tx:
            return tx.execute(query, params)

    # -- схема

    def recreate_schema(self) -> None:
        """Удалить схему со всеми данными и создать заново по скриптам из sql/."""
        name = sql.Identifier(self.schema)
        with self.pool.connection() as conn:
            conn.execute(sql.SQL("DROP SCHEMA IF EXISTS {} CASCADE").format(name))
            conn.execute(sql.SQL("CREATE SCHEMA {}").format(name))
            conn.execute(sql.SQL("SET search_path TO {}").format(name))
            for script in SCHEMA_SCRIPTS:
                conn.execute((SQL_DIR / script).read_text(encoding="utf-8"))

    def drop_schema(self) -> None:
        with self.pool.connection() as conn:
            conn.execute(sql.SQL("DROP SCHEMA IF EXISTS {} CASCADE").format(sql.Identifier(self.schema)))
