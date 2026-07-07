"""API routes for listing datasets, episodes, and serving images."""
import asyncio
import os
import re
import json
import subprocess
import tempfile
import time
from typing import Dict, List
from pathlib import Path
from typing import Optional, AsyncGenerator
import pandas as pd
from database import get_all_crops, list_annotations
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse, StreamingResponse

from config import DATA_ROOT, DEFAULT_CAMERA_MAPPING
import database, models
from models import DatasetInfo, EpisodeInfo

router = APIRouter(prefix="/api/datasets", tags=["datasets"])

# Camera name pattern: <camera>_rgb_<frame>.jpg
CAMERA_PATTERN = re.compile(r"^(.+)_rgb_(\d+)\.jpg$")


def _load_force_from_excel(ep_dir: Path) -> Dict[int, List[float]]:
    excel_path = ep_dir / "episode_data.xlsx"
    if not excel_path.exists():
        return {}
    import pandas as pd
    df = pd.read_excel(excel_path)
    # 把所有NaN填充为0
    df = df.fillna(0.0)
    force_dict = {}
    for _, row in df.iterrows():
        frame_id = int(row["frame_id"])
        vec = [
            float(row["right_arm_force_data_0"]),
            float(row["right_arm_force_data_1"]),
            float(row["right_arm_force_data_2"]),
            float(row["right_arm_force_data_3"]),
            float(row["right_arm_force_data_4"]),
            float(row["right_arm_force_data_5"]),
        ]
        force_dict[frame_id] = vec
    return force_dict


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
    datasets = _discover_datasets(DATA_ROOT)
    result = []
    from database import get_annotation_stats
    for ds_name in datasets:
        ds_path = DATA_ROOT / ds_name
        episodes = _discover_episodes(DATA_ROOT, ds_name)
        total_frames = 0
        all_cameras = set()
        if episodes:
            for ep in episodes:
                ep_dir = ds_path / ep
                cams = _scan_cameras(ep_dir)
                for cam in cams:
                    all_cameras.add(cam)
                if cams:
                    total_frames += _count_frames(ep_dir, cams[0])

        stats = get_annotation_stats(ds_name)
        # 修复：全局列表不传crop，直接空Dict
        result.append(DatasetInfo(
            name=ds_name,
            episode_count=len(episodes),
            annotated_count=stats["success_count"] + stats["failure_count"],
            total_frames=total_frames,
            cameras=list(all_cameras),
            crop_configs={},
        ).model_dump())
    return result


@router.get("/{dataset}/episodes")
def list_episodes(dataset: str):
    """List all episodes in a dataset with metadata."""
    ds_path = DATA_ROOT / dataset
    if not ds_path.exists():
        raise HTTPException(status_code=404, detail="Dataset not found")

    episodes = _discover_episodes(DATA_ROOT, dataset)
    # 读取裁剪配置
    crops = get_all_crops(dataset)

    result = []
    for ep_name in episodes:
        ep_dir = ds_path / ep_name
        cameras = _scan_cameras(ep_dir)
        mapping = _get_camera_mapping(ep_dir)
        frame_count = _count_frames(ep_dir, cameras[0]) if cameras else 0
        # 读取标注
        annotations = list_annotations(dataset, ep_name)
        annotated_count = sum(a["end_frame"] - a["start_frame"] + 1 for a in annotations)
        # 读取六维力数据
        force_data = _load_force_from_excel(ep_dir)

        result.append(EpisodeInfo(
            name=ep_name,
            dataset=dataset,
            frame_count=frame_count,
            cameras=cameras,
            camera_mapping=mapping,
            annotated_count=annotated_count,
            crop_configs=crops,
            force_6d=force_data,
        ).model_dump())

    return result


@router.get("/{dataset}/episodes/{episode}/info")
def get_episode_info(dataset: str, episode: str):
    """Get detailed info about a single episode."""
    ep_dir = DATA_ROOT / dataset / episode
    if not ep_dir.exists():
        raise HTTPException(status_code=404, detail="Episode not found")

    cameras = _scan_cameras(ep_dir)
    mapping = _get_camera_mapping(ep_dir)
    frame_count = _count_frames(ep_dir, cameras[0]) if cameras else 0
    force_data = _load_force_from_excel(ep_dir)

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
        force_6d=force_data,
    ).model_dump()


@router.get("/{dataset}/episodes/{episode}/frames/{camera}/{frame}.jpg")
def get_frame(dataset: str, episode: str, camera: str, frame: int):
    """Serve a single camera frame as JPEG."""
    ep_dir = DATA_ROOT / dataset / episode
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
    ep_dir = DATA_ROOT / dataset / episode
    if not ep_dir.exists():
        raise HTTPException(status_code=404, detail="Episode not found")

    test_img = ep_dir / f"{camera}_rgb_0.jpg"
    if not test_img.exists():
        raise HTTPException(status_code=404, detail=f"Camera not found")

    VIDEO_DIR.mkdir(exist_ok=True)
    mp4_path = VIDEO_DIR / f"{dataset}_{episode}_{camera}.mp4"

    if not mp4_path.exists():
        cmd = [
            "ffmpeg", "-y",
            "-framerate", "20",
            "-start_number", "0",
            "-i", str(ep_dir / f"{camera}_rgb_%d.jpg"),
            "-c:v", "libx264",
            "-preset", "ultrafast",
            "-crf", "23",
            "-g", "1", "-keyint_min", "1",
            "-pix_fmt", "yuv420p",
            "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",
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
    start: int = Query(0),
    fps: int = Query(20, ge=1, le=120),
):
    """MJPEG stream: pushes frames as multipart/x-mixed-replace."""
    ep_dir = DATA_ROOT / dataset / episode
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