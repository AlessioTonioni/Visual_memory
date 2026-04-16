#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
source .venv/bin/activate 2>/dev/null || true
exec uvicorn app.main:app --host "${HOST:-0.0.0.0}" --port "${PORT:-8080}" --workers 1
