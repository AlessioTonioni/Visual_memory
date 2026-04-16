"""Gemini API wrapper.

Uses the google-genai SDK to handle two tasks:
  1. Captioning an image with a subject-biased prompt (gemini-3-flash-preview)
  2. Producing multimodal embeddings in a shared image/text space (gemini-embedding-2-preview)

Both tasks call the API synchronously. Calls happen on item upload and search;
there's no background queue at this scale.
"""
from __future__ import annotations

import numpy as np
from google import genai
from google.genai import types

from .config import CAPTION_MODEL, EMBEDDING_MODEL, GEMINI_API_KEY

CAPTION_PROMPT = (
    "Describe the most prominent object in this image in one or two short sentences. "
    "Focus on what the object is, its distinguishing features, and any visible text or markings. "
    "If there is no clear subject, briefly describe the overall scene."
)

_client: genai.Client | None = None


def client() -> genai.Client:
    global _client
    if _client is None:
        if not GEMINI_API_KEY:
            raise RuntimeError("GEMINI_API_KEY is not set")
        _client = genai.Client(api_key=GEMINI_API_KEY)
    return _client


def _image_part(image_bytes: bytes, mime: str = "image/jpeg") -> types.Part:
    return types.Part.from_bytes(data=image_bytes, mime_type=mime)


def generate_caption(image_bytes: bytes) -> str:
    resp = client().models.generate_content(
        model=CAPTION_MODEL,
        contents=[_image_part(image_bytes), CAPTION_PROMPT],
    )
    return (resp.text or "").strip()


def _embed(contents, task_type: str) -> np.ndarray:
    resp = client().models.embed_content(
        model=EMBEDDING_MODEL,
        contents=contents,
        config=types.EmbedContentConfig(task_type=task_type),
    )
    values = resp.embeddings[0].values
    vec = np.asarray(values, dtype=np.float32)
    norm = np.linalg.norm(vec)
    if norm > 0:
        vec = vec / norm
    return vec


def embed_image(image_bytes: bytes, task_type: str = "RETRIEVAL_DOCUMENT") -> np.ndarray:
    return _embed([_image_part(image_bytes)], task_type)


def embed_text(text: str, task_type: str = "RETRIEVAL_DOCUMENT") -> np.ndarray:
    return _embed([text], task_type)
