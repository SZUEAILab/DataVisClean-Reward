"""Classifier Data Selector — FastAPI backend."""
import argparse
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

DATA_ROOT: Path = Path(".")


@asynccontextmanager
async def lifespan(app: FastAPI):
    global DATA_ROOT
    import sys
    # Parse --data-root from command line args
    # uvicorn passes extra args after the app module
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-root", type=str, default=os.environ.get("DATA_ROOT", "."))
    args, _ = parser.parse_known_args()
    DATA_ROOT = Path(args.data_root).resolve()
    if not DATA_ROOT.exists():
        print(f"WARNING: data-root '{DATA_ROOT}' does not exist")
    else:
        print(f"Data root: {DATA_ROOT}")

    from database import init_db
    init_db()
    yield


app = FastAPI(title="Classifier Data Selector", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


from routers.annotations import router as annotations_router
app.include_router(annotations_router)

from routers.datasets import router as datasets_router
app.include_router(datasets_router)

from routers.export import router as export_router
app.include_router(export_router)


@app.get("/api/health")
def health():
    return {"status": "ok", "data_root": str(DATA_ROOT)}
