"""Ошибки бизнес-правил. REST и Socket.IO превращают их в ответ с русским сообщением."""


class AppError(Exception):
    """Ошибка, которую можно показать пользователю."""

    status = 400

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class Unauthorized(AppError):
    status = 401


class Forbidden(AppError):
    status = 403


class NotFound(AppError):
    status = 404


class Conflict(AppError):
    """Действие противоречит текущему состоянию данных (статус турнира, занятое имя и т. п.)."""

    status = 409
