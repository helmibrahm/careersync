import os
import re
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import URL, make_url
from sqlalchemy.exc import ArgumentError

from .auth_config import secret


def database_url() -> URL:
    try:
        raw = os.environ.get("CAREERSYNC_DATABASE_URL")
        url = (
            make_url(raw)
            if raw
            else URL.create(
                "postgresql+psycopg",
                username="careersync",
                host="db",
                password=os.environ.get("CAREERSYNC_DB_PASSWORD"),
                database="careersync",
            )
        )
    except ArgumentError:
        raise RuntimeError("Invalid CareerSync database configuration") from None
    if (
        url.drivername != "postgresql+psycopg"
        or not url.database
        or not url.host
        or (not raw and not url.password)
    ):
        raise RuntimeError("CareerSync requires a PostgreSQL connection")
    return url


def production_database_url() -> URL:
    try:
        user = os.environ.get("CAREERSYNC_DATABASE_USER", "")
        if (
            os.getenv("CAREERSYNC_ENV") != "private"
            or user not in {"careersync_app", "careersync_migrate"}
            or "CAREERSYNC_DATABASE_URL" in os.environ
            or not os.getenv("CAREERSYNC_DATABASE_PASSWORD_FILE")
        ):
            raise ValueError
        password = secret("CAREERSYNC_DATABASE_PASSWORD")
        if not re.fullmatch(r"[0-9a-f]{48,128}", password):
            raise ValueError
    except OSError, ValueError:
        raise RuntimeError(
            "Invalid CareerSync production database configuration"
        ) from None
    return URL.create(
        "postgresql+psycopg",
        username=user,
        password=password,
        host="db",
        database="careersync",
    )


def private_database_url() -> URL:
    if (
        "CAREERSYNC_DATABASE_PASSWORD_FILE" in os.environ
        or "CAREERSYNC_DATABASE_USER" in os.environ
    ):
        return production_database_url()
    if not os.environ.get("CAREERSYNC_DATABASE_URL"):
        raise RuntimeError("Private mode requires explicit database configuration")
    return database_url()


def local_zone() -> ZoneInfo:
    try:
        return ZoneInfo(os.environ.get("CAREERSYNC_TIME_ZONE", "Asia/Kuala_Lumpur"))
    except ZoneInfoNotFoundError, ValueError:
        raise RuntimeError("Invalid CareerSync time zone") from None
