import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
DATA_DIR = Path(os.getenv("DATA_DIR", "./data")).resolve()
IMAGES_DIR = DATA_DIR / "images"
DB_PATH = DATA_DIR / "db.sqlite"

CAPTION_MODEL = "gemini-3.1-flash-lite-preview"
EMBEDDING_MODEL = "gemini-embedding-2-preview"

IMAGE_MAX_DIM = 1024
IMAGE_QUALITY = 85

SCORE_WEIGHTS_IMAGE = {"visual": 0.7, "caption": 0.3}
SCORE_WEIGHTS_COMBINED = {"visual": 0.5, "caption": 0.2, "text": 0.3}

DATA_DIR.mkdir(parents=True, exist_ok=True)
IMAGES_DIR.mkdir(parents=True, exist_ok=True)
