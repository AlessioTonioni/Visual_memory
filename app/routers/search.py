import base64
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import gemini
from ..config import SCORE_WEIGHTS_COMBINED, SCORE_WEIGHTS_IMAGE
from ..db import decode_embedding, get_conn, group_descendants, item_row_to_dict
from ..search import score as score_fn

router = APIRouter(prefix="/api/search", tags=["search"])


class SearchRequest(BaseModel):
    image: Optional[str] = None  # base64 (data URL or raw b64)
    text: Optional[str] = None
    scope_group_id: Optional[int] = None
    top_k: int = 10


def _decode_image(data: str) -> bytes:
    if "," in data and data.startswith("data:"):
        data = data.split(",", 1)[1]
    try:
        return base64.b64decode(data)
    except Exception:
        raise HTTPException(400, "image must be base64-encoded")


@router.post("")
def search(req: SearchRequest):
    if not req.image and not req.text:
        raise HTTPException(400, "at least one of image or text is required")

    visual_q = None
    caption_q = None
    text_q = None

    try:
        if req.image:
            from .. import images as img_mod

            query_jpeg = img_mod.resize_to_jpeg(_decode_image(req.image))
            visual_q = gemini.embed_image(query_jpeg, task_type="RETRIEVAL_QUERY")
            auto_caption = gemini.generate_caption(query_jpeg)
            caption_q = gemini.embed_text(auto_caption, task_type="RETRIEVAL_QUERY")
        if req.text:
            text_q = gemini.embed_text(req.text.strip(), task_type="RETRIEVAL_QUERY")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(502, f"gemini failure: {e}")

    weights = SCORE_WEIGHTS_COMBINED if (req.image and req.text) else SCORE_WEIGHTS_IMAGE

    with get_conn() as conn:
        if req.scope_group_id is not None:
            ids = group_descendants(conn, req.scope_group_id)
            if not ids:
                return []
            placeholders = ",".join("?" * len(ids))
            rows = conn.execute(
                f"SELECT id, title, image_path, caption, group_id, created_at, "
                f"embedding_visual, embedding_caption "
                f"FROM items WHERE group_id IN ({placeholders})",
                ids,
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, title, image_path, caption, group_id, created_at, "
                "embedding_visual, embedding_caption FROM items"
            ).fetchall()

    scored = []
    for r in rows:
        s = score_fn(
            visual_q,
            caption_q,
            text_q,
            decode_embedding(r["embedding_visual"]),
            decode_embedding(r["embedding_caption"]),
            weights,
        )
        d = item_row_to_dict(r)
        d["score"] = round(s, 4)
        scored.append(d)

    scored.sort(key=lambda x: x["score"], reverse=True)
    return scored[: req.top_k]
