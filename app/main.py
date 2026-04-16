from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .config import IMAGES_DIR
from .db import init_db
from .routers import groups, items, search, widgets

app = FastAPI(title="Visual Memory", docs_url="/api/docs", openapi_url="/api/openapi.json")

init_db()

app.include_router(groups.router)
app.include_router(items.router)
app.include_router(widgets.router)
app.include_router(search.router)

STATIC_DIR = Path(__file__).parent.parent / "static"

app.mount("/images", StaticFiles(directory=IMAGES_DIR), name="images")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
def index():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/favicon.ico")
def favicon():
    f = STATIC_DIR / "favicon.ico"
    return FileResponse(f) if f.exists() else FileResponse(STATIC_DIR / "index.html")
