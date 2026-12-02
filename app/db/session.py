import os

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from core import config

# Connections the API may hold open at once = DB_POOL_SIZE + DB_MAX_OVERFLOW (per server process).
# Keep (processes x this) under your database's connection limit (Postgres default is 100).
engine = create_engine(
    config.DATABASE_URL,
    pool_pre_ping=True,      # test a pooled connection before use; replace ones the DB closed while idle
    pool_recycle=280,        # retire connections after ~5 min, before most hosts cut idle ones
    pool_size=int(os.getenv("DB_POOL_SIZE", "10")),
    max_overflow=int(os.getenv("DB_MAX_OVERFLOW", "10")),
    # When a rush uses every connection, wait a little for one to free up instead of failing at once.
    # (Visitors reading the site never reach the database any more, so only forms and the CMS ever wait here.)
    pool_timeout=int(os.getenv("DB_POOL_TIMEOUT", "20")),
    connect_args={"connect_timeout": 10},
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
