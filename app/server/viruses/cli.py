"""Команды Flask CLI: `flask --app viruses <команда>` (из папки app/server)."""

from __future__ import annotations

import click
from flask import Flask

from .extensions import get_db


def register_commands(app: Flask) -> None:
    @app.cli.command("init-db")
    @click.option("--yes", is_flag=True, help="Не спрашивать подтверждение.")
    def init_db(yes: bool):
        """Пересоздать схему базы данных (все данные удаляются)."""
        db = get_db()
        if not yes:
            click.confirm(f"Удалить схему {db.schema} со всеми данными и создать заново?", abort=True)
        db.recreate_schema()
        click.echo(f"Схема {db.schema} создана.")

    @app.cli.command("create-admin")
    @click.argument("username")
    @click.argument("email")
    @click.password_option()
    def create_admin(username: str, email: str, password: str):
        """Добавить учётную запись администратора."""
        from .auth.service import register

        user = register(get_db(), username, email, password)
        get_db().execute("UPDATE users SET role = 'admin' WHERE id = %s", (user["id"],))
        click.echo(f"Администратор {user['username']} добавлен.")

    @app.cli.command("seed")
    @click.option("--yes", is_flag=True, help="Не спрашивать подтверждение.")
    def seed(yes: bool):
        """Пересоздать схему и заполнить базу начальными и тестовыми данными."""
        from .seed import run_seed

        db = get_db()
        if not yes:
            click.confirm(f"Схема {db.schema} будет пересоздана. Продолжить?", abort=True)
        db.recreate_schema()
        for line in run_seed(db):
            click.echo(line)
