import os

from alembic import context
from sqlalchemy import create_engine, pool

from careersync import gmail_live_models as gmail_live_models
from careersync import gmail_store as gmail_store
from careersync import identity_models as identity_models
from careersync.config import database_url, private_database_url
from careersync.models import Base


def migrate() -> None:
    url = (
        private_database_url()
        if os.getenv("CAREERSYNC_ENV") == "private"
        else database_url()
    )
    if context.is_offline_mode():
        context.configure(url=url, target_metadata=Base.metadata, literal_binds=True)
        with context.begin_transaction():
            context.run_migrations()
        return
    engine = create_engine(url, poolclass=pool.NullPool, hide_parameters=True)
    try:
        with engine.connect() as connection:
            context.configure(connection=connection, target_metadata=Base.metadata)
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()


migrate()
