### Database connections for carb counter, auth, and prediction ###

import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.engine import URL
from sqlalchemy.orm import declarative_base, sessionmaker

# Load environment variables from a local .env file (if it exists)
load_dotenv(Path(__file__).resolve().parent / ".env")

# Support MYSQL_DB_URL directly, or fall back to individual DB_* variables
MYSQL_DB_URL = os.environ.get("MYSQL_DB_URL")
if not MYSQL_DB_URL:
    DB_USER = os.getenv("DB_USER") or "root"
    DB_PASSWORD = os.getenv("DB_PASSWORD")
    DB_HOST = os.getenv("DB_HOST") or "127.0.0.1"
    DB_PORT = int(os.getenv("DB_PORT") or 3306)
    DB_NAME = os.getenv("DB_NAME") or "nutrition_data"

    MYSQL_DB_URL = URL.create(
        drivername="mysql+pymysql",
        username=DB_USER,
        password=DB_PASSWORD,
        host=DB_HOST,
        port=DB_PORT,
        database=DB_NAME,
    )

engine = create_engine(MYSQL_DB_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()
