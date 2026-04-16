import json
import sqlite3
from contextlib import contextmanager
from typing import Any, Iterator, Optional

import numpy as np

from .config import DB_PATH

SCHEMA = """
CREATE TABLE IF NOT EXISTS groups (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  parent_id  INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_groups_parent ON groups(parent_id);

CREATE TABLE IF NOT EXISTS items (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  title              TEXT NOT NULL,
  image_path         TEXT NOT NULL,
  caption            TEXT,
  group_id           INTEGER REFERENCES groups(id) ON DELETE SET NULL,
  embedding_visual   BLOB,
  embedding_caption  BLOB,
  created_at         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_items_group ON items(group_id);

CREATE TABLE IF NOT EXISTS widgets (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id    INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  payload    TEXT NOT NULL,
  position   INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_widgets_item ON widgets(item_id);
"""


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


@contextmanager
def get_conn() -> Iterator[sqlite3.Connection]:
    conn = _connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(SCHEMA)


def encode_embedding(vec: np.ndarray) -> bytes:
    return np.asarray(vec, dtype=np.float32).tobytes()


def decode_embedding(blob: Optional[bytes]) -> Optional[np.ndarray]:
    if not blob:
        return None
    return np.frombuffer(blob, dtype=np.float32)


def row_to_dict(row: sqlite3.Row) -> dict[str, Any]:
    return {k: row[k] for k in row.keys()}


def widget_row_to_dict(row: sqlite3.Row) -> dict[str, Any]:
    d = row_to_dict(row)
    d["payload"] = json.loads(d["payload"]) if d.get("payload") else {}
    return d


def item_row_to_dict(row: sqlite3.Row, include_embeddings: bool = False) -> dict[str, Any]:
    d = row_to_dict(row)
    if not include_embeddings:
        d.pop("embedding_visual", None)
        d.pop("embedding_caption", None)
    return d


def group_descendants(conn: sqlite3.Connection, group_id: int) -> list[int]:
    """Return the group and all descendants recursively."""
    cur = conn.execute(
        """
        WITH RECURSIVE tree(id) AS (
            SELECT id FROM groups WHERE id = ?
            UNION ALL
            SELECT g.id FROM groups g JOIN tree t ON g.parent_id = t.id
        )
        SELECT id FROM tree
        """,
        (group_id,),
    )
    return [r["id"] for r in cur.fetchall()]
