"""Базаи SQLite: сохтор, пайвастшавӣ ва маълумоти намунавӣ."""
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from .content import SAMPLE_LEARNERS

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT UNIQUE,            -- NULL барои корбарони намунавӣ (ворид шуда наметавонанд)
  name TEXT NOT NULL,
  password_hash TEXT,
  xp INTEGER NOT NULL DEFAULT 0,
  perfect INTEGER NOT NULL DEFAULT 0,
  fast INTEGER NOT NULL DEFAULT 0,
  sample_lessons INTEGER           -- танҳо барои корбарони намунавӣ
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS videos (
  user_id INTEGER NOT NULL, lesson_id TEXT NOT NULL, PRIMARY KEY (user_id, lesson_id)
);
CREATE TABLE IF NOT EXISTS exercises (
  user_id INTEGER NOT NULL, lesson_id TEXT NOT NULL, idx INTEGER NOT NULL,
  solved INTEGER NOT NULL DEFAULT 0, revealed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, lesson_id, idx)
);
CREATE TABLE IF NOT EXISTS seen (          -- саволҳое, ки корбар аллакай дуруст ҷавоб додааст
  user_id INTEGER NOT NULL, question_id TEXT NOT NULL, last_day TEXT NOT NULL,
  PRIMARY KEY (user_id, question_id)
);
CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL, quiz_id TEXT NOT NULL,
  items TEXT NOT NULL,             -- JSON: [{"id":..., "order":[...]}]
  answers TEXT NOT NULL,           -- JSON
  started REAL NOT NULL, ends REAL NOT NULL,
  finished REAL, result TEXT,
  correct INTEGER, total INTEGER, xp INTEGER
);
CREATE INDEX IF NOT EXISTS attempts_user ON attempts(user_id, quiz_id);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_attempt ON attempts(user_id, quiz_id) WHERE finished IS NULL;
CREATE INDEX IF NOT EXISTS users_xp ON users(xp);
"""


def path() -> str:
    return os.getenv("DB_PATH", str(Path(__file__).resolve().parent.parent / "data.sqlite3"))


@contextmanager
def connect(write: bool = False):
    """Пайвастшавӣ. write=True транзаксияро фавран қулф мекунад, то XP ду бор дода нашавад."""
    con = sqlite3.connect(path(), timeout=10, isolation_level=None)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    try:
        con.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield con
        con.execute("COMMIT")
    except BaseException:
        if con.in_transaction:
            con.execute("ROLLBACK")
        raise
    finally:
        con.close()


def init() -> None:
    con = sqlite3.connect(path())
    con.execute("PRAGMA journal_mode = WAL")
    con.executescript(SCHEMA)
    empty = con.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0
    if empty and os.getenv("SEED_DEMO", "1") == "1":
        con.executemany("INSERT INTO users (name, xp, sample_lessons) VALUES (?, ?, ?)", SAMPLE_LEARNERS)
    con.commit()
    con.close()
