#!/usr/bin/env bash
# deploy.sh — push local changes to the Pi and restart the service.
# Usage: ./deploy.sh [user@host] [remote_dir]
# Works for both first-time setup and subsequent deploys.

set -euo pipefail

PI="${1:-alessio@raspino.local}"
REMOTE_DIR="${2:-/home/alessio/visual-memory}"
SERVICE="visual-memory"

# The working tree is rsynced as-is, so uncommitted edits would go live.
if [ -n "$(git -C "$(dirname "$0")" status --porcelain --untracked-files=no)" ] && [ "${ALLOW_DIRTY:-0}" != "1" ]; then
  echo "!! Uncommitted changes in tracked files — commit them first, or rerun with ALLOW_DIRTY=1:"
  git -C "$(dirname "$0")" status --short --untracked-files=no
  exit 1
fi

echo "==> Ensuring $REMOTE_DIR exists on Pi..."
ssh "$PI" "mkdir -p $REMOTE_DIR"

echo "==> Syncing app files..."
rsync -avz --delete \
  --exclude '.venv' \
  --exclude 'data' \
  --exclude '.git' \
  --exclude '__pycache__' \
  --exclude '*.pyc' \
  --exclude '.env' \
  --exclude '.env.local' \
  --exclude 'deploy.sh' \
  --exclude 'deploy_to_pi.sh' \
  --exclude '.claude' \
  --exclude 'backup.log' \
  --exclude '.last_backup' \
  ./ "$PI:$REMOTE_DIR/"

echo "==> Copying .env..."
rsync -avz .env "$PI:$REMOTE_DIR/.env"

echo "==> Ensuring data directories exist on Pi..."
ssh "$PI" "mkdir -p $REMOTE_DIR/data/images"

echo "==> Ensuring system dependencies..."
ssh "$PI" "sudo apt-get install -y libopenblas0 libopenjp2-7 -qq 2>&1 | tail -2"

echo "==> Setting up Python venv on Pi..."
ssh "$PI" "
  set -e
  cd $REMOTE_DIR
  if [ ! -d .venv ]; then
    echo '  Creating venv...'
    python3 -m venv .venv
  fi
  echo '  Installing/updating dependencies...'
  .venv/bin/pip install --upgrade pip -q
  .venv/bin/pip install -q -r requirements.txt
"

echo "==> Registering backup cron job..."
ssh "$PI" "chmod +x $REMOTE_DIR/backup-db.sh && (crontab -l 2>/dev/null | grep -v backup-db.sh; echo '0 2 * * * $REMOTE_DIR/backup-db.sh >> $REMOTE_DIR/backup.log 2>&1') | crontab -"

echo "==> Installing systemd service..."
ssh "$PI" "sudo cp $REMOTE_DIR/systemd/visual-memory.service /etc/systemd/system/$SERVICE.service && sudo systemctl daemon-reload"

echo "==> Restarting service..."
if ssh "$PI" "systemctl is-active --quiet $SERVICE"; then
  ssh "$PI" "sudo systemctl restart $SERVICE"
  echo "  Service restarted."
else
  ssh "$PI" "sudo systemctl enable --now $SERVICE"
  echo "  Service enabled and started."
fi

echo ""
echo "==> Checking service status..."
ssh "$PI" "systemctl status $SERVICE --no-pager -l"

echo ""
echo "Done. App running at http://$PI:8080 (or Tailscale equivalent)"
