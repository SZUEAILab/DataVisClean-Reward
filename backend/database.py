"""SQLite database operations for annotations."""
from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

DB_PATH: Path = Path("annotations.db")


def get_db() -> sqlite3.Connection:
    """Get a database connection with row_factory set."""
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db():
    """Create tables if they don't exist."""
    conn = get_db()
    conn.execute("""
        CREATE TABLE IF NOT EXISTS annotations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            dataset TEXT NOT NULL,
            episode TEXT NOT NULL,
            start_frame INTEGER NOT NULL,
            end_frame INTEGER NOT NULL,
            label INTEGER NOT NULL CHECK(label IN (0, 1)),
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
    """)
    conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_annotations_dataset_episode
        ON annotations(dataset, episode)
    """)
    conn.commit()
    conn.close()


def list_annotations(dataset: str, episode: str) -> list[dict]:
    """List all annotation segments for an episode."""
    conn = get_db()
    rows = conn.execute(
        "SELECT * FROM annotations WHERE dataset = ? AND episode = ? ORDER BY start_frame",
        (dataset, episode),
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def create_annotation(data: dict) -> dict:
    """Create a new annotation segment. Returns the created row."""
    conn = get_db()
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
    cursor = conn.execute(
        """INSERT INTO annotations (dataset, episode, start_frame, end_frame, label, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (data["dataset"], data["episode"], data["start_frame"], data["end_frame"],
         data["label"], now, now),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM annotations WHERE id = ?", (cursor.lastrowid,)).fetchone()
    conn.close()
    return dict(row)


def update_annotation(annotation_id: int, data: dict) -> Optional[dict]:
    """Update an annotation segment. Returns updated row or None."""
    conn = get_db()
    row = conn.execute("SELECT * FROM annotations WHERE id = ?", (annotation_id,)).fetchone()
    if not row:
        conn.close()
        return None

    updates = {}
    for field in ["start_frame", "end_frame", "label"]:
        if field in data and data[field] is not None:
            updates[field] = data[field]

    if not updates:
        conn.close()
        return dict(row)

    updates["updated_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
    set_clause = ", ".join(f"{k} = ?" for k in updates)
    values = list(updates.values()) + [annotation_id]
    conn.execute(f"UPDATE annotations SET {set_clause} WHERE id = ?", values)
    conn.commit()
    updated = conn.execute("SELECT * FROM annotations WHERE id = ?", (annotation_id,)).fetchone()
    conn.close()
    return dict(updated)


def delete_annotation(annotation_id: int) -> bool:
    """Delete an annotation segment. Returns True if deleted."""
    conn = get_db()
    cursor = conn.execute("DELETE FROM annotations WHERE id = ?", (annotation_id,))
    conn.commit()
    deleted = cursor.rowcount > 0
    conn.close()
    return deleted


def get_annotation_stats(dataset: str) -> dict:
    """Get annotation statistics for a dataset."""
    conn = get_db()
    total_success = conn.execute(
        "SELECT COALESCE(SUM(end_frame - start_frame + 1), 0) FROM annotations WHERE dataset = ? AND label = 1",
        (dataset,),
    ).fetchone()[0]
    total_failure = conn.execute(
        "SELECT COALESCE(SUM(end_frame - start_frame + 1), 0) FROM annotations WHERE dataset = ? AND label = 0",
        (dataset,),
    ).fetchone()[0]
    episodes = conn.execute(
        "SELECT DISTINCT episode FROM annotations WHERE dataset = ?",
        (dataset,),
    ).fetchall()
    conn.close()
    return {
        "success_count": total_success,
        "failure_count": total_failure,
        "annotated_episodes": [e[0] for e in episodes],
    }


# ── Dataset config (unified) ───────────────────────────────────────

def init_config_table():
    conn = get_db()
    conn.execute("""
        CREATE TABLE IF NOT EXISTS dataset_configs (
            dataset TEXT PRIMARY KEY,
            config_json TEXT NOT NULL DEFAULT '{}'
        )
    """)
    conn.commit()
    conn.close()


def get_config(dataset: str) -> str | None:
    conn = get_db()
    row = conn.execute("SELECT config_json FROM dataset_configs WHERE dataset = ?", (dataset,)).fetchone()
    conn.close()
    return row["config_json"] if row else None


def set_config(dataset: str, config_json: str):
    conn = get_db()
    conn.execute(
        "INSERT OR REPLACE INTO dataset_configs (dataset, config_json) VALUES (?, ?)",
        (dataset, config_json),
    )
    conn.commit()
    conn.close()


# ── Legacy crop access (delegates to unified config) ────────────────

def get_all_crops(dataset: str) -> dict:
    import json
    cfg = json.loads(get_config(dataset) or "{}")
    return cfg.get("crops", {})
