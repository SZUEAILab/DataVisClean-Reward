"""API routes for listing datasets, episodes, and serving images."""
import asyncio
import os
import re
import json
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Optional, AsyncGenerator

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse

import main
from models import DatasetInfo, EpisodeInfo

router = APIRouter(prefix="/api/datasets", tags=["datasets"])

# Camera name pattern: <camera>_rgb_<frame>.jpg
CAMERA_PATTERN = re.compile(r"^(.+)_rgb_(\d+)\.jpg$")

# Default camera mapping for classifier
DEFAULT_CAMERA_MAPPING = {
    "RealSense_head": "side1_classifier",
    "RealSense_wrist": "wrist1_classifier",
}


def _scan_cameras(episode_dir: Path) -> list:
    """Scan an episode directory and discover camera names from image files."""
    cameras = set()
    for f in os.listdir(episode_dir):
        m = CAMERA_PATTERN.match(f)
        if m:
            cameras.add(m.group(1))
    return sorted(cameras)


def _count_frames(episode_dir: Path, camera: str) -> int:
    """Count how many frames exist for a given camera."""
    count = 0
    prefix = f"{camera}_rgb_"
    for f in os.listdir(episode_dir):
        if f.startswith(prefix) and f.endswith(".jpg"):
            count += 1
    return count


def _discover_datasets(data_root: Path) -> list:
    """List all dataset directories (subdirs containing episode dirs with images)."""
    datasets = []
    if not data_root.exists():
        return datasets
    for entry in sorted(os.listdir(data_root)):
        entry_path = data_root / entry
        if not entry_path.is_dir():
            continue
        # Check if it contains episode directories with jpg files
        for sub in os.listdir(entry_path):
            sub_path = entry_path / sub
            if sub_path.is_dir() and any(f.endswith(".jpg") for f in os.listdir(sub_path)):
                datasets.append(entry)
                break
    return datasets


def _discover_episodes(data_root: Path, dataset: str) -> list:
    """List all episode directories inside a dataset."""
    dataset_path = data_root / dataset
    episodes = []
    for entry in sorted(os.listdir(dataset_path)):
        entry_path = dataset_path / entry
        if entry_path.is_dir() and any(f.endswith(".jpg") for f in os.listdir(entry_path)):
            episodes.append(entry)
    return episodes


def _get_camera_mapping(episode_dir: Path) -> dict:
    """Get camera name mapping. Try loading from session_meta.json, fall back to defaults."""
    meta_path = episode_dir / "session_meta.json"
    mapping = {}
    original_cameras = _scan_cameras(episode_dir)
    for cam in original_cameras:
        mapping[cam] = DEFAULT_CAMERA_MAPPING.get(cam, cam)
    return mapping


@router.get("")
def list_datasets():
    """List all available datasets."""
    datasets = _discover_datasets(main.DATA_ROOT)
    result = []
    from database import get_annotation_stats
    for ds_name in datasets:
        ds_path = main.DATA_ROOT / ds_name
        episodes = _discover_episodes(main.DATA_ROOT, ds_name)
        total_frames = 0
        all_cameras = set()
        if episodes:
            for ep in episodes:
                ep_dir = ds_path / ep
                cams = _scan_cameras(ep_dir)
                for cam in cams:
                    all_cameras.add(cam)
                # Count frames using first camera only (annotation is per-frame, not per-camera)
                if cams:
                    total_frames += _count_frames(ep_dir, cams[0])

        stats = get_annotation_stats(ds_name)
        from database import get_all_crops
        result.append(DatasetInfo(
            name=ds_name,
            episode_count=len(episodes),
            annotated_count=stats["success_count"] + stats["failure_count"],
            total_frames=total_frames,
            cameras=list(all_cameras),
            crop_configs=get_all_crops(ds_name),
        ).model_dump())
    return result


@router.get("/{dataset}/episodes")
def list_episodes(dataset: str):
    """List all episodes in a dataset with metadata."""
    ds_path = main.DATA_ROOT / dataset
    if not ds_path.exists():
        raise HTTPException(status_code=404, detail="Dataset not found")

    episodes = _discover_episodes(main.DATA_ROOT, dataset)
    from database import list_annotations, get_all_crops
    crops = get_all_crops(dataset)

    result = []
    for ep_name in episodes:
        ep_dir = ds_path / ep_name
        cameras = _scan_cameras(ep_dir)
        mapping = _get_camera_mapping(ep_dir)
        frame_count = _count_frames(ep_dir, cameras[0]) if cameras else 0
        annotations = list_annotations(dataset, ep_name)
        annotated_count = sum(a["end_frame"] - a["start_frame"] + 1 for a in annotations)

        result.append(EpisodeInfo(
            name=ep_name,
            dataset=dataset,
            frame_count=frame_count,
            cameras=cameras,
            camera_mapping=mapping,
            annotated_count=annotated_count,
            crop_configs=crops,
        ).model_dump())

    return result


@router.get("/{dataset}/episodes/{episode}/info")
def get_episode_info(dataset: str, episode: str):
    """Get detailed info about a single episode."""
    ep_dir = main.DATA_ROOT / dataset / episode
    if not ep_dir.exists():
        raise HTTPException(status_code=404, detail="Episode not found")

    cameras = _scan_cameras(ep_dir)
    mapping = _get_camera_mapping(ep_dir)
    frame_count = _count_frames(ep_dir, cameras[0]) if cameras else 0

    from database import list_annotations
    annotations = list_annotations(dataset, episode)
    annotated_count = sum(a["end_frame"] - a["start_frame"] + 1 for a in annotations)

    return EpisodeInfo(
        name=episode,
        dataset=dataset,
        frame_count=frame_count,
        cameras=cameras,
        camera_mapping=mapping,
        annotated_count=annotated_count,
    ).model_dump()


@router.get("/{dataset}/episodes/{episode}/frames/{camera}/{frame}.jpg")
def get_frame(dataset: str, episode: str, camera: str, frame: int):
    """Serve a single camera frame as JPEG."""
    ep_dir = main.DATA_ROOT / dataset / episode
    if not ep_dir.exists():
        raise HTTPException(status_code=404, detail="Episode not found")

    image_path = ep_dir / f"{camera}_rgb_{frame}.jpg"
    if not image_path.exists():
        raise HTTPException(status_code=404, detail=f"Frame not found: {camera}_rgb_{frame}.jpg")

    return FileResponse(
        image_path,
        media_type="image/jpeg",
        headers={"Cache-Control": "public, max-age=3600"},
    )


VIDEO_DIR = Path("videos")


@router.get("/{dataset}/episodes/{episode}/video/{camera}.mp4")
def get_video(dataset: str, episode: str, camera: str):
    """Generate (or serve cached) H.264 MP4 from image sequence."""
    ep_dir = main.DATA_ROOT / dataset / episode
    if not ep_dir.exists():
        raise HTTPException(status_code=404, detail="Episode not found")

    # Check image sequence exists
    test_img = ep_dir / f"{camera}_rgb_0.jpg"
    if not test_img.exists():
        raise HTTPException(status_code=404, detail=f"Camera not found: {camera}")

    VIDEO_DIR.mkdir(exist_ok=True)
    mp4_path = VIDEO_DIR / f"{dataset}_{episode}_{camera}.mp4"

    if not mp4_path.exists():
        # Encode with ffmpeg: ultrafast preset for speed, CRF 23 for quality
        cmd = [
            "ffmpeg", "-y",
            "-framerate", "20",
            "-start_number", "0",
            "-i", str(ep_dir / f"{camera}_rgb_%d.jpg"),
            "-c:v", "libx264",
            "-preset", "ultrafast",
            "-crf", "23",
            "-g", "1", "-keyint_min", "1",  # all I-frames for frame-accurate seek
            "-pix_fmt", "yuv420p",
            "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",  # ensure even dimensions
            str(mp4_path),
        ]
        subprocess.run(cmd, check=True, capture_output=True, timeout=120)

    return FileResponse(
        mp4_path,
        media_type="video/mp4",
        headers={
            "Cache-Control": "public, max-age=86400",
            "Accept-Ranges": "bytes",
        },
    )


@router.get("/{dataset}/episodes/{episode}/stream/{camera}")
async def stream_frames(
    dataset: str,
    episode: str,
    camera: str,
    start: int = Query(0, ge=0),
    fps: int = Query(20, ge=1, le=120),
):
    """MJPEG stream: pushes frames as multipart/x-mixed-replace.

    Browser usage: <img src="/api/datasets/{dataset}/{episode}/stream/{camera}?start=0&fps=20" />
    The browser will keep the connection open and display frames as they arrive.
    """
    ep_dir = main.DATA_ROOT / dataset / episode
    if not ep_dir.exists():
        raise HTTPException(status_code=404, detail="Episode not found")

    frame_count = _count_frames(ep_dir, camera)
    if frame_count == 0:
        raise HTTPException(status_code=404, detail="No frames found for camera")

    interval = 1.0 / fps
    boundary = b"mjpegframe"

    async def generate() -> AsyncGenerator[bytes, None]:
        frame_idx = start % frame_count
        while True:
            image_path = ep_dir / f"{camera}_rgb_{frame_idx}.jpg"
            if image_path.exists():
                data = image_path.read_bytes()
                yield (
                    b"--" + boundary + b"\r\n"
                    b"Content-Type: image/jpeg\r\n"
                    b"Content-Length: " + str(len(data)).encode() + b"\r\n\r\n"
                    + data + b"\r\n"
                )
            frame_idx = (frame_idx + 1) % frame_count
            await asyncio.sleep(interval)

    return StreamingResponse(
        generate(),
        media_type=f"multipart/x-mixed-replace; boundary={boundary.decode()}",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "close",
            "Pragma": "no-cache",
        },
    )


# ── Force/torque data API ────────────────────────────────────────────

import pandas as pd


def _read_xlsx_force(dataset: str, episode: str) -> dict | None:
    """Read 6-axis force/torque time series from episode xlsx.

    Returns a dict with:
      - frames: list of frame indices
      - raw_force: {Fx,Fy,Fz,Tx,Ty,Tz} each list of floats  (原始六维力)
      - zero_force: {Fx,Fy,Fz,Tx,Ty,Tz} each list of floats (已标定去重力)

    zero_force 是经过标定、去掉了末端夹爪重力后的六维力，前端直接用。

    Returns None if the xlsx file doesn't exist or has no force columns.
    """
    ep_dir = main.DATA_ROOT / dataset / episode
    xlsx_path = ep_dir / "episode_data.xlsx"
    if not xlsx_path.exists():
        return None

    try:
        df = pd.read_excel(xlsx_path, engine="openpyxl")
    except Exception:
        return None

    # Detect arm: match "_force_data_0" but NOT "*_zero_force_data_0"
    force_cols_raw = [c for c in df.columns
                      if c.endswith("_force_data_0")
                      and "_zero_force_data_0" not in c
                      and "_work_zero_force_data_0" not in c
                      and "_tool_zero_force_data_0" not in c]
    force_cols_zero = [c for c in df.columns
                       if c.endswith("_zero_force_data_0")
                       and "_work_zero_force_data_0" not in c
                       and "_tool_zero_force_data_0" not in c]

    if not force_cols_raw and not force_cols_zero:
        return None

    prefix_raw = force_cols_raw[0].replace("_force_data_0", "") if force_cols_raw else None
    prefix_zero = force_cols_zero[0].replace("_zero_force_data_0", "") if force_cols_zero else None

    axis_names = ["Fx", "Fy", "Fz", "Tx", "Ty", "Tz"]
    frames = df["frame_id"].tolist() if "frame_id" in df.columns else list(range(len(df)))

    def _safe_float(v) -> float:
        try:
            f = float(v)
            if pd.isna(f):
                return 0.0
            return f
        except (ValueError, TypeError):
            return 0.0

    raw_force = {}
    zero_force = {}
    for i, name in enumerate(axis_names):
        raw_col = f"{prefix_raw}_force_data_{i}" if prefix_raw else None
        zero_col = f"{prefix_zero}_zero_force_data_{i}" if prefix_zero else None

        raw_vals = df[raw_col].tolist() if raw_col and raw_col in df.columns else None
        zero_vals = df[zero_col].tolist() if zero_col and zero_col in df.columns else None

        if raw_vals is not None:
            raw_force[name] = [_safe_float(v) for v in raw_vals]
        if zero_vals is not None:
            zero_force[name] = [_safe_float(v) for v in zero_vals]

    return {
        "frames": frames,
        "raw_force": raw_force,
        "zero_force": zero_force,
        "axis_names": axis_names,
    }


@router.get("/{dataset}/episodes/{episode}/force")
def get_force_data(dataset: str, episode: str):
    """Get 6-axis force/torque time series for an episode.

    Returns de-zeroed force (raw - zero) suitable for Chart.js visualization.
    """
    ep_dir = main.DATA_ROOT / dataset / episode
    if not ep_dir.exists():
        raise HTTPException(status_code=404, detail="Episode not found")

    data = _read_xlsx_force(dataset, episode)
    if data is None:
        raise HTTPException(status_code=404, detail="No force data in this episode")

    return data
