from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..db import get_conn, row_to_dict

router = APIRouter(prefix="/api/groups", tags=["groups"])


class GroupIn(BaseModel):
    name: str
    parent_id: Optional[int] = None


class GroupPatch(BaseModel):
    name: Optional[str] = None
    parent_id: Optional[int] = None


def _build_tree(rows: list[dict]) -> list[dict]:
    by_id: dict[int, dict] = {r["id"]: {**r, "children": []} for r in rows}
    roots: list[dict] = []
    for node in by_id.values():
        parent_id = node.get("parent_id")
        if parent_id and parent_id in by_id:
            by_id[parent_id]["children"].append(node)
        else:
            roots.append(node)
    return roots


@router.get("")
def list_groups():
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, name, parent_id, created_at FROM groups ORDER BY name"
        ).fetchall()
    return _build_tree([row_to_dict(r) for r in rows])


@router.post("", status_code=201)
def create_group(body: GroupIn):
    with get_conn() as conn:
        if body.parent_id is not None:
            parent = conn.execute(
                "SELECT id FROM groups WHERE id = ?", (body.parent_id,)
            ).fetchone()
            if not parent:
                raise HTTPException(404, "parent group not found")
        cur = conn.execute(
            "INSERT INTO groups (name, parent_id) VALUES (?, ?)",
            (body.name.strip(), body.parent_id),
        )
        row = conn.execute(
            "SELECT id, name, parent_id, created_at FROM groups WHERE id = ?",
            (cur.lastrowid,),
        ).fetchone()
    return row_to_dict(row)


@router.patch("/{group_id}")
def update_group(group_id: int, body: GroupPatch):
    with get_conn() as conn:
        existing = conn.execute(
            "SELECT id FROM groups WHERE id = ?", (group_id,)
        ).fetchone()
        if not existing:
            raise HTTPException(404, "group not found")
        fields, values = [], []
        if body.name is not None:
            fields.append("name = ?")
            values.append(body.name.strip())
        if body.parent_id is not None or "parent_id" in body.model_fields_set:
            if body.parent_id == group_id:
                raise HTTPException(400, "group cannot be its own parent")
            fields.append("parent_id = ?")
            values.append(body.parent_id)
        if fields:
            values.append(group_id)
            conn.execute(f"UPDATE groups SET {', '.join(fields)} WHERE id = ?", values)
        row = conn.execute(
            "SELECT id, name, parent_id, created_at FROM groups WHERE id = ?",
            (group_id,),
        ).fetchone()
    return row_to_dict(row)


@router.delete("/{group_id}", status_code=204)
def delete_group(group_id: int):
    with get_conn() as conn:
        conn.execute("DELETE FROM groups WHERE id = ?", (group_id,))
    return None
