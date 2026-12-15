import os
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import URL, make_url
from sqlalchemy.exc import ArgumentError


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


def private_database_url() -> URL:
    if not os.environ.get("CAREERSYNC_DATABASE_URL"):
        raise RuntimeError("Private mode requires explicit database configuration")
    return database_url()


def local_zone() -> ZoneInfo:
    try:
        return ZoneInfo(os.environ.get("CAREERSYNC_TIME_ZONE", "Asia/Kuala_Lumpur"))
    except ZoneInfoNotFoundError, ValueError:
        raise RuntimeError("Invalid CareerSync time zone") from None
