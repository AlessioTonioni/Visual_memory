# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Setup
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # then set GEMINI_API_KEY

# Run dev server
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8080 --reload

# Or use the provided script (reads HOST/PORT from .env)
./run.sh

# Syntax-check Python
python3 -c "import ast; [ast.parse(open(p).read()) for p in ['app/main.py', ...]]"

# Syntax-check frontend JS
node --check static/app.js
```

There are no automated tests. Verify by running the server and exercising the API with curl.

## Architecture

**Backend** is a single-process FastAPI app (`app/main.py`) targeting Raspberry Pi 2 — single uvicorn worker, no background tasks, no ORM.

**Data layer** (`app/db.py`) uses stdlib `sqlite3` directly with a manual schema (`SCHEMA` string). The `get_conn()` context manager handles commit/rollback. Embeddings are stored as raw float32 BLOBs via `encode_embedding`/`decode_embedding` (numpy tobytes/frombuffer). No migrations — schema uses `CREATE TABLE IF NOT EXISTS`.

**Gemini integration** (`app/gemini.py`) has two responsibilities: captioning images with `gemini-3.5-flash-lite` (via the Interactions API, `store=False`) and producing multimodal embeddings with `gemini-embedding-2` (via `models.embed_content`, which Interactions does not cover). The client is a lazily-initialised singleton. Index-time calls use `task_type="RETRIEVAL_DOCUMENT"`, query-time use `RETRIEVAL_QUERY`. Both image and text share the same embedding space, enabling cross-modal retrieval.

**Retrieval pipeline** (`app/routers/search.py` + `app/search.py`): for an image query, three signals are computed — visual embedding, auto-caption embedding (from the query image), and optionally a user text embedding. Scores are combined as a weighted average that self-normalises when signals are missing. Weights live in `config.py` (`SCORE_WEIGHTS_IMAGE` for image-only, `SCORE_WEIGHTS_COMBINED` for image+text). Search scope is resolved to a flat list of group IDs via a recursive CTE (`group_descendants`).

**Frontend** (`static/`) is a Vue 3 SPA loaded via CDN ESM import — no build step. All component definitions, the reactive store, and the hash router live in `static/app.js`. The `store` reactive object (groups + flat group list) is module-level and must be explicitly returned from each component's `setup()` to be available in templates. Hash routing is implemented manually; routes are parsed in `parseHash()` and synced on `hashchange`.

**Widget types** are an enum enforced in `app/routers/widgets.py`: `NOTE`, `COUNTER`, `DATE_REMINDER`, `LOCATION`. Each stores its state as a JSON `payload` field. To add a new type: add it to `ALLOWED_TYPES`, define defaults in `ItemScreen.addWidget()`, and add a new Vue component in `app.js` registered in `WidgetHost`.

**Images** are resized to 1024px JPEG on ingest (`app/images.py`). For search queries, `resize_to_jpeg()` is used (in-memory, no disk write); for item creation, `resize_and_save()` persists to `DATA_DIR/images/`.

## Deployment

`deploy.sh` handles everything for both first-time and incremental deploys to `alessio@raspino.local:/home/alessio/visual-memory`. It: ensures system deps (`libopenblas0 libopenjp2-7` — required by numpy and Pillow on armv7l), rsyncs app files (excludes `.venv`, `data/`, `.env`), copies `.env` separately, creates/updates the venv, installs the systemd service, and restarts it. The backup cron entry is also re-registered on each deploy.

`backup-db.sh` backs up `data/db.sqlite` to `gdrive:backups/visual-memory/` via rclone, only when the DB has changed since last backup. Runs nightly at 2am via cron.

**Pi system dependencies** (one-time, handled by `deploy.sh`): `libopenblas0` (numpy 2.x), `libopenjp2-7` (Pillow). Plain `uvicorn` (no `[standard]`) is intentional — avoids compiling uvloop on armv7l where `python3-dev` is absent.

## Key config

All tunable constants are in `app/config.py`: model names, image dimensions, score weights. `DATA_DIR` defaults to `./data` and is created on import.
