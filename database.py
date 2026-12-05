"""Database connection configured through environment variables or .env."""

import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

load_dotenv(Path(__file__).resolve().parent / ".env")
MYSQL_DB_URL = os.environ.get("MYSQL_DB_URL")
if not MYSQL_DB_URL:
    raise RuntimeError("MYSQL_DB_URL must be set in .env or the environment")
engine = create_engine(MYSQL_DB_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()
