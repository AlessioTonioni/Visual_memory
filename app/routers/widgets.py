import json
from typing import Any, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..db import get_conn, widget_row_to_dict

router = APIRouter(tags=["widgets"])

ALLOWED_TYPES = {"NOTE", "COUNTER", "DATE_REMINDER", "LOCATION"}


class WidgetIn(BaseModel):
    type: str
    payload: dict[str, Any] = {}
    position: Optional[int] = None


class WidgetPatch(BaseModel):
    payload: Optional[dict[str, Any]] = None
    position: Optional[int] = None


def _fetch_widget(conn, widget_id: int) -> dict:
    row = conn.execute(
        "SELECT id, item_id, type, payload, position, created_at, updated_at "
        "FROM widgets WHERE id = ?",
        (widget_id,),
    ).fetchone()
    if not row:
        raise HTTPException(404, "widget not found")
    return widget_row_to_dict(row)


@router.post("/api/items/{item_id}/widgets", status_code=201)
def create_widget(item_id: int, body: WidgetIn):
    if body.type not in ALLOWED_TYPES:
        raise HTTPException(400, f"unknown widget type: {body.type}")
    with get_conn() as conn:
        item = conn.execute("SELECT id FROM items WHERE id = ?", (item_id,)).fetchone()
        if not item:
            raise HTTPException(404, "item not found")
        if body.position is None:
            pos = conn.execute(
                "SELECT COALESCE(MAX(position), -1) + 1 AS p FROM widgets WHERE item_id = ?",
                (item_id,),
            ).fetchone()["p"]
        else:
            pos = body.position
        cur = conn.execute(
            "INSERT INTO widgets (item_id, type, payload, position) VALUES (?, ?, ?, ?)",
            (item_id, body.type, json.dumps(body.payload), pos),
        )
        return _fetch_widget(conn, cur.lastrowid)


@router.patch("/api/widgets/{widget_id}")
def update_widget(widget_id: int, body: WidgetPatch):
    with get_conn() as conn:
        existing = conn.execute("SELECT id FROM widgets WHERE id = ?", (widget_id,)).fetchone()
        if not existing:
            raise HTTPException(404, "widget not found")
        fields, values = [], []
        if body.payload is not None:
            fields.append("payload = ?")
            values.append(json.dumps(body.payload))
        if body.position is not None:
            fields.append("position = ?")
            values.append(body.position)
        if fields:
            fields.append("updated_at = datetime('now')")
            values.append(widget_id)
            conn.execute(f"UPDATE widgets SET {', '.join(fields)} WHERE id = ?", values)
        return _fetch_widget(conn, widget_id)


@router.delete("/api/widgets/{widget_id}", status_code=204)
def delete_widget(widget_id: int):
    with get_conn() as conn:
        conn.execute("DELETE FROM widgets WHERE id = ?", (widget_id,))
    return None
