import json
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from .. import gemini, images
from ..db import (
    encode_embedding,
    get_conn,
    group_descendants,
    item_row_to_dict,
    widget_row_to_dict,
)

router = APIRouter(prefix="/api/items", tags=["items"])


class ItemPatch(BaseModel):
    title: Optional[str] = None
    group_id: Optional[int] = None


def _fetch_item(conn, item_id: int) -> dict:
    row = conn.execute(
        "SELECT id, title, image_path, caption, group_id, created_at FROM items WHERE id = ?",
        (item_id,),
    ).fetchone()
    if not row:
        raise HTTPException(404, "item not found")
    item = item_row_to_dict(row)
    wrows = conn.execute(
        "SELECT id, item_id, type, payload, position, created_at, updated_at "
        "FROM widgets WHERE item_id = ? ORDER BY position, id",
        (item_id,),
    ).fetchall()
    item["widgets"] = [widget_row_to_dict(r) for r in wrows]
    return item


@router.get("")
def list_items(group_id: Optional[int] = None, scope: str = "direct"):
    """List items.

    - group_id omitted → all items
    - group_id set + scope=direct → only items directly in that group
    - group_id set + scope=subtree → items in that group and descendants
    """
    with get_conn() as conn:
        if group_id is None:
            rows = conn.execute(
                "SELECT id, title, image_path, caption, group_id, created_at "
                "FROM items ORDER BY created_at DESC"
            ).fetchall()
        elif scope == "subtree":
            ids = group_descendants(conn, group_id)
            placeholders = ",".join("?" * len(ids))
            rows = conn.execute(
                f"SELECT id, title, image_path, caption, group_id, created_at "
                f"FROM items WHERE group_id IN ({placeholders}) ORDER BY created_at DESC",
                ids,
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, title, image_path, caption, group_id, created_at "
                "FROM items WHERE group_id = ? ORDER BY created_at DESC",
                (group_id,),
            ).fetchall()
    return [item_row_to_dict(r) for r in rows]


@router.get("/{item_id}")
def get_item(item_id: int):
    with get_conn() as conn:
        return _fetch_item(conn, item_id)


@router.post("", status_code=201)
async def create_item(
    title: str = Form(...),
    group_id: Optional[int] = Form(None),
    widgets: Optional[str] = Form(None),
    image: UploadFile = File(...),
):
    raw = await image.read()
    if not raw:
        raise HTTPException(400, "image is empty")

    try:
        initial_widgets = json.loads(widgets) if widgets else []
    except json.JSONDecodeError:
        raise HTTPException(400, "widgets must be valid JSON")

    image_name, jpeg_bytes = images.resize_and_save(raw)

    try:
        caption = gemini.generate_caption(jpeg_bytes)
        visual_vec = gemini.embed_image(jpeg_bytes, task_type="RETRIEVAL_DOCUMENT")
        caption_vec = gemini.embed_text(caption, task_type="RETRIEVAL_DOCUMENT")
    except Exception as e:
        images.delete_image(image_name)
        raise HTTPException(502, f"gemini failure: {e}")

    with get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO items (title, image_path, caption, group_id, embedding_visual, embedding_caption) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                title.strip(),
                image_name,
                caption,
                group_id,
                encode_embedding(visual_vec),
                encode_embedding(caption_vec),
            ),
        )
        item_id = cur.lastrowid
        for pos, w in enumerate(initial_widgets):
            conn.execute(
                "INSERT INTO widgets (item_id, type, payload, position) VALUES (?, ?, ?, ?)",
                (item_id, w["type"], json.dumps(w.get("payload", {})), pos),
            )
        return _fetch_item(conn, item_id)


@router.patch("/{item_id}")
def update_item(item_id: int, body: ItemPatch):
    with get_conn() as conn:
        existing = conn.execute("SELECT id FROM items WHERE id = ?", (item_id,)).fetchone()
        if not existing:
            raise HTTPException(404, "item not found")
        fields, values = [], []
        if body.title is not None:
            fields.append("title = ?")
            values.append(body.title.strip())
        if "group_id" in body.model_fields_set:
            fields.append("group_id = ?")
            values.append(body.group_id)
        if fields:
            values.append(item_id)
            conn.execute(f"UPDATE items SET {', '.join(fields)} WHERE id = ?", values)
        return _fetch_item(conn, item_id)


@router.delete("", status_code=204)
def delete_all_items():
    with get_conn() as conn:
        rows = conn.execute("SELECT image_path FROM items").fetchall()
        for row in rows:
            images.delete_image(row["image_path"])
        conn.execute("DELETE FROM items")
    return None


@router.delete("/{item_id}", status_code=204)
def delete_item(item_id: int):
    with get_conn() as conn:
        row = conn.execute("SELECT image_path FROM items WHERE id = ?", (item_id,)).fetchone()
        if row:
            images.delete_image(row["image_path"])
            conn.execute("DELETE FROM items WHERE id = ?", (item_id,))
    return None
