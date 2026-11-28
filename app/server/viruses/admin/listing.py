"""Постраничные таблицы с фильтрами и сортировкой для администрирования.

Запрос собирается из базового SELECT, условий фильтров и сортировки по столбцу
из белого списка (имя столбца приходит от клиента, поэтому в SQL попадает только
заранее известное выражение).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from ..db import Database
from ..errors import AppError

MAX_LIMIT = 200


@dataclass
class Listing:
    """Описание таблицы: базовый запрос и допустимые сортировки."""

    sql: str                              # SELECT ... FROM ... (без WHERE и ORDER BY)
    sorts: dict[str, str]                 # имя для клиента → выражение SQL
    default_sort: str
    default_order: str = "desc"
    where: list[str] = field(default_factory=list)
    params: dict[str, Any] = field(default_factory=dict)

    def filter(self, condition: str, **params) -> "Listing":
        self.where.append(condition)
        self.params.update(params)
        return self

    def fetch(self, db: Database, args) -> dict:
        """args — параметры запроса (sort, order, limit, offset). Возвращает {items, total}."""
        sort = args.get("sort") or self.default_sort
        if sort not in self.sorts:
            raise AppError(f"Нельзя сортировать по «{sort}»")
        order = (args.get("order") or self.default_order).lower()
        if order not in ("asc", "desc"):
            raise AppError("Порядок сортировки: asc или desc")
        try:
            limit = min(max(int(args.get("limit", 50)), 1), MAX_LIMIT)
            offset = max(int(args.get("offset", 0)), 0)
        except (TypeError, ValueError) as exc:
            raise AppError("Неверные параметры страницы") from exc

        where = f" WHERE {' AND '.join(self.where)}" if self.where else ""
        base = f"SELECT * FROM ({self.sql}) AS t{where}"
        items = db.fetch_all(
            f"{base} ORDER BY {self.sorts[sort]} {order} NULLS LAST, id {order} LIMIT %(_limit)s OFFSET %(_offset)s",
            {**self.params, "_limit": limit, "_offset": offset},
        )
        total = db.scalar(f"SELECT count(*) FROM ({base}) AS c", self.params)
        return {"items": items, "total": total, "limit": limit, "offset": offset}


def text(args, name: str) -> str:
    return (args.get(name) or "").strip()


def flag(args, name: str) -> bool | None:
    """Фильтр «да/нет»: 'true' / 'false', иначе не задан."""
    value = text(args, name).lower()
    return {"true": True, "false": False}.get(value)


def integer(args, name: str) -> int | None:
    value = text(args, name)
    if not value:
        return None
    try:
        return int(value)
    except ValueError as exc:
        raise AppError(f"Параметр {name} должен быть числом") from exc
