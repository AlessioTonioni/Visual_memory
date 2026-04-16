from __future__ import annotations

from typing import Optional

import numpy as np


def cosine(a: np.ndarray, b: np.ndarray) -> float:
    """Cosine similarity. Assumes inputs may or may not be normalised."""
    na = np.linalg.norm(a)
    nb = np.linalg.norm(b)
    if na == 0 or nb == 0:
        return 0.0
    return float(np.dot(a, b) / (na * nb))


def score(
    visual_query: Optional[np.ndarray],
    caption_query: Optional[np.ndarray],
    text_query: Optional[np.ndarray],
    item_visual: Optional[np.ndarray],
    item_caption: Optional[np.ndarray],
    weights: dict[str, float],
) -> float:
    """Combine available query signals against an item's stored embeddings.

    Weights are normalised across signals that actually have both sides of the
    comparison — missing signals simply don't contribute, and the remaining
    ones are re-weighted proportionally so the score stays in [0, 1].
    """
    contribs: list[tuple[float, float]] = []
    if visual_query is not None and item_visual is not None:
        contribs.append((weights.get("visual", 0.0), cosine(visual_query, item_visual)))
    if caption_query is not None and item_caption is not None:
        contribs.append((weights.get("caption", 0.0), cosine(caption_query, item_caption)))
    if text_query is not None and item_caption is not None:
        contribs.append((weights.get("text", 0.0), cosine(text_query, item_caption)))

    total_w = sum(w for w, _ in contribs)
    if total_w == 0:
        return 0.0
    return sum((w / total_w) * s for w, s in contribs)
