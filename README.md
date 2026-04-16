# Visual Memory

Personal self-hosted webapp for cataloguing visual items and retrieving them via camera snap or text query. See `Design.md` for full design.

## Quick start

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# edit .env and set GEMINI_API_KEY
./run.sh
```

Open http://localhost:8080 on your phone (same LAN) or via Tailscale.

## Deployment (Raspberry Pi)

```bash
./deploy.sh
```

Handles first-time setup and incremental deploys: syncs files, installs system deps, sets up the venv, registers the systemd service, and restarts the app. Target: `alessio@raspino.local:/home/alessio/visual-memory`.

DB is backed up nightly to Google Drive via rclone (`gdrive:backups/visual-memory/`). Cron is registered automatically by `deploy.sh`.
