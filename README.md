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
sudo cp systemd/visual-memory.service /etc/systemd/system/
sudo systemctl enable --now visual-memory
```
