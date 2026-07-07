"""Classifier Data Selector — FastAPI backend."""
import argparse
import asyncio
import json
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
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

    from database import init_db, init_config_table
    init_db()
    init_config_table()

    # Periodic cleanup: stale files + task memory
    async def periodic_cleanup():
        import time
        from routers.export import _export_tasks
        max_age = 900  # 15 minutes
        while True:
            await asyncio.sleep(600)  # every 10 minutes
            now = time.time()
            for cache_dir in [Path("exports"), Path("videos")]:
                if cache_dir.exists():
                    for f in list(cache_dir.iterdir()):
                        if f.is_file() and (now - f.stat().st_mtime) > max_age:
                            try:
                                f.unlink()
                                print(f"Cleaned up: {f}")
                            except Exception:
                                pass
            # Prune task memory
            if len(_export_tasks) > 50:
                keys = list(_export_tasks.keys())
                for k in keys[:-50]:
                    del _export_tasks[k]

    cleanup_handle = asyncio.create_task(periodic_cleanup())

    yield

    cleanup_handle.cancel()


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

from routers.dataset_config import router as config_router
app.include_router(config_router)


@app.websocket("/ws/{dataset}/{episode}")
async def websocket_stream(ws: WebSocket, dataset: str, episode: str):
    """Unified WebSocket: serves all frames (playback + seek), replacing HTTP.

    Client JSON: {"action":"init","cameras":[...]} → {"ready":true,...}
                {"action":"play","start":N,"fps":N}  → streaming
                {"action":"seek","frame":N}           → one frame, then pause
                {"action":"pause"}                     → stop streaming
                {"action":"fps","fps":N}              → change speed
    Binary frame: [1B cam_idx][4B frame# BE][4B len BE][JPEG]
    """
    await ws.accept()
    ep_dir = DATA_ROOT / dataset / episode
    if not ep_dir.exists():
        await ws.send_json({"error": "Episode not found"})
        await ws.close()
        return

    try:
        import re
        cameras: list = []
        frame_count = 0
        fps = 20
        playing = False
        frame_idx = 0

        # Wait for init
        raw = await ws.receive_text()
        cfg = json.loads(raw)
        if cfg.get("action") != "init":
            await ws.send_json({"error": "Expected init action"})
            await ws.close()
            return

        cameras = cfg.get("cameras", [])
        if not cameras:
            await ws.send_json({"error": "No cameras specified"})
            await ws.close()
            return
        for cam in cameras:
            if not (ep_dir / f"{cam}_rgb_0.jpg").exists():
                await ws.send_json({"error": f"Camera not found: {cam}"})
                await ws.close()
                return

        cam_pattern = re.compile(rf"^{re.escape(cameras[0])}_rgb_(\d+)\.jpg$")
        for f in os.listdir(ep_dir):
            m = cam_pattern.match(f)
            if m:
                n = int(m.group(1))
                if n + 1 > frame_count:
                    frame_count = n + 1

        await ws.send_json({"ready": True, "frame_count": frame_count, "cameras": cameras})

        async def send_frame(fnum: int):
            for ci, cam in enumerate(cameras):
                p = ep_dir / f"{cam}_rgb_{fnum}.jpg"
                if p.exists():
                    d = p.read_bytes()
                    h = bytes([ci,
                              (fnum >> 24) & 0xFF, (fnum >> 16) & 0xFF,
                              (fnum >> 8) & 0xFF, fnum & 0xFF,
                              (len(d) >> 24) & 0xFF, (len(d) >> 16) & 0xFF,
                              (len(d) >> 8) & 0xFF, len(d) & 0xFF])
                    await ws.send_bytes(h + d)

        async def recv(timeout: float | None = None):
            try:
                r = await asyncio.wait_for(ws.receive_text(), timeout=timeout)
                return json.loads(r)
            except asyncio.TimeoutError:
                return None

        while True:
            cmd = await recv()
            if cmd is None:
                continue
            a = cmd.get("action", "")

            if a == "play":
                playing = True
                frame_idx = cmd.get("start", frame_idx) % max(frame_count, 1)
                fps = min(cmd.get("fps", fps), 60)
                interval = 1.0 / fps
                while playing:
                    await send_frame(frame_idx)
                    frame_idx = (frame_idx + 1) % frame_count
                    c = await recv(timeout=interval)
                    if c:
                        ca = c.get("action", "")
                        if ca == "pause":
                            playing = False
                        elif ca == "seek":
                            frame_idx = c["frame"] % max(frame_count, 1)
                            await send_frame(frame_idx)
                            playing = False
                        elif ca == "fps":
                            fps = min(c.get("fps", fps), 60)
                            interval = 1.0 / fps
                        elif ca == "stop":
                            return

            elif a == "seek":
                fnum = cmd.get("frame", 0) % max(frame_count, 1)
                frame_idx = fnum
                playing = False
                await send_frame(fnum)

            elif a == "pause":
                playing = False

            elif a == "fps":
                fps = min(cmd.get("fps", fps), 60)

            elif a == "prefetch":
                frames = cmd.get("frames", [])
                for f in frames:
                    await send_frame(f)

            elif a == "stop":
                return

    except WebSocketDisconnect:
        pass
    except Exception:
        pass


@app.get("/api/health")
def health():
    return {"status": "ok", "data_root": str(DATA_ROOT)}
