"""Export annotations as pickle files for classifier training."""
import os
import pickle
import shutil
from datetime import datetime
from pathlib import Path

import numpy as np
from PIL import Image
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

import main
from database import list_annotations, get_annotation_stats
from models import ExportInfo
from routers.datasets import DEFAULT_CAMERA_MAPPING

router = APIRouter(prefix="/api/datasets", tags=["export"])

# Store latest export results per dataset for download
_latest_exports: dict[str, dict] = {}
EXPORT_DIR = Path("exports")


def _build_transition(dataset: str, episode: str, frame: int, label: int,
                      camera_mapping: dict) -> dict:
    """Build a single transition dict from a frame."""
    ep_dir = main.DATA_ROOT / dataset / episode

    observations = {}
    for orig_cam, classifier_key in camera_mapping.items():
        img_path = ep_dir / f"{orig_cam}_rgb_{frame}.jpg"
        if img_path.exists():
            img = np.array(Image.open(img_path))
        else:
            img = np.zeros((128, 128, 3), dtype=np.uint8)
        observations[classifier_key] = img

    observations["state"] = {
        "tcp_pose": np.zeros(6, dtype=np.float32),
        "tcp_vel": np.zeros(6, dtype=np.float32),
        "tcp_force": np.zeros(3, dtype=np.float32),
        "tcp_torque": np.zeros(3, dtype=np.float32),
        "gripper_pose": np.zeros(2, dtype=np.float32),
    }

    return {
        "observations": observations,
        "actions": np.zeros(7, dtype=np.float32),
        "labels": label,
    }


@router.get("/{dataset}/export/info")
def export_info(dataset: str):
    """Get annotation statistics for exporting."""
    stats = get_annotation_stats(dataset)
    return ExportInfo(
        dataset=dataset,
        success_count=stats["success_count"],
        failure_count=stats["failure_count"],
        episode_count=len(stats["annotated_episodes"]),
        annotated_episodes=stats["annotated_episodes"],
    ).model_dump()


@router.post("/{dataset}/export")
def export_dataset(dataset: str):
    """Export all annotated frames as pickle files."""
    ds_path = main.DATA_ROOT / dataset
    if not ds_path.exists():
        raise HTTPException(status_code=404, detail="Dataset not found")

    camera_mapping = {}
    for entry in sorted(os.listdir(ds_path)):
        ep_dir = ds_path / entry
        if ep_dir.is_dir():
            cameras = set()
            for f in os.listdir(ep_dir):
                if f.endswith(".jpg") and "_rgb_" in f:
                    cam = f.rsplit("_rgb_", 1)[0]
                    cameras.add(cam)
            for cam in cameras:
                camera_mapping[cam] = DEFAULT_CAMERA_MAPPING.get(cam, cam)
            break

    success_transitions = []
    failure_transitions = []

    annotated_episodes = get_annotation_stats(dataset)["annotated_episodes"]

    for ep_name in annotated_episodes:
        annotations = list_annotations(dataset, ep_name)
        for seg in annotations:
            for frame in range(seg["start_frame"], seg["end_frame"] + 1):
                transition = _build_transition(
                    dataset, ep_name, frame, seg["label"], camera_mapping
                )
                if seg["label"] == 1:
                    success_transitions.append(transition)
                else:
                    failure_transitions.append(transition)

    EXPORT_DIR.mkdir(exist_ok=True)
    timestamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")

    success_name = f"{dataset}_success_images_{timestamp}.pkl"
    failure_name = f"{dataset}_failure_images_{timestamp}.pkl"
    success_path = EXPORT_DIR / success_name
    failure_path = EXPORT_DIR / failure_name

    with open(success_path, "wb") as f:
        pickle.dump(success_transitions, f)

    with open(failure_path, "wb") as f:
        pickle.dump(failure_transitions, f)

    result = {
        "success": True,
        "success_path": success_name,
        "failure_path": failure_name,
        "success_count": len(success_transitions),
        "failure_count": len(failure_transitions),
    }
    _latest_exports[dataset] = result
    return result


@router.get("/{dataset}/export/download/{filename}")
def download_export(dataset: str, filename: str):
    """Download an exported pickle file."""
    filepath = EXPORT_DIR / filename
    if not filepath.exists():
        raise HTTPException(status_code=404, detail="Export file not found")
    return FileResponse(filepath, media_type="application/octet-stream", filename=filename)
