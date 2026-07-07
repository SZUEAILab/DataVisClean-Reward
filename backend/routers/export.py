"""Export annotations as pickle files for classifier training."""
import os
import pickle
import threading
import time
import uuid
from datetime import datetime
from pathlib import Path

import numpy as np
from PIL import Image
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

import main
from database import list_annotations, get_annotation_stats, get_all_crops
from models import ExportInfo
from routers.dataset_config import get_dataset_config

router = APIRouter(prefix="/api/datasets", tags=["export"])

EXPORT_DIR = Path("exports")

# Background export tasks: {task_id: {status, progress, result}}
_export_tasks: dict[str, dict] = {}


def _build_transition(dataset: str, episode: str, frame: int, label: int,
                      camera_mapping: dict, crops: dict | None = None) -> dict:
    """Build a single transition dict from a frame. Applies crop if configured."""
    ep_dir = main.DATA_ROOT / dataset / episode

    observations = {}
    for orig_cam, classifier_key in camera_mapping.items():
        img_path = ep_dir / f"{orig_cam}_rgb_{frame}.jpg"
        if img_path.exists():
            img_full = Image.open(img_path)
            # Apply crop for classifier image (crop in [y1,y2,x1,x2] format)
            img_classifier = img_full.copy()
            crop = (crops or {}).get(orig_cam)
            if crop and isinstance(crop, list) and len(crop) == 4 and crop[2] < crop[3]:
                img_classifier = img_classifier.crop((crop[2], crop[0], crop[3], crop[1]))
            img_classifier = img_classifier.resize((128, 128), Image.LANCZOS)
            observations[classifier_key] = np.array(img_classifier)

            # Also include policy image (same camera, full frame, resized)
            policy_key = classifier_key.replace("_classifier", "_policy")
            img_policy = img_full.resize((128, 128), Image.LANCZOS)
            observations[policy_key] = np.array(img_policy)
        else:
            obs = np.zeros((128, 128, 3), dtype=np.uint8)
            observations[classifier_key] = obs
            policy_key = classifier_key.replace("_classifier", "_policy")
            observations[policy_key] = obs

    # State: flattened concatenation of proprio keys (6+6+3+3+2 = 20 dims)
    observations["state"] = np.zeros(20, dtype=np.float32)

    return {
        "observations": observations,
        "next_observations": observations,  # placeholder: same as current
        "actions": np.zeros(7, dtype=np.float32),
        "rewards": float(label),  # 1.0 for success, 0.0 for failure
        "masks": 1.0,
        "dones": 1.0,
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


def _run_export(dataset: str, task_id: str, max_fail_ratio: int = 0):
    """Run export in background thread, updating _export_tasks progress."""
    try:
        ds_path = main.DATA_ROOT / dataset
        # Use dataset config key mapping
        cfg = get_dataset_config(dataset)
        key_map = cfg.get("key_mapping", {})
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
                    camera_mapping[cam] = key_map.get(cam, cam)
                break

        crops = get_all_crops(dataset)
        annotated_episodes = get_annotation_stats(dataset)["annotated_episodes"]

        # Count total frames for progress
        total_frames = 0
        for ep_name in annotated_episodes:
            annotations = list_annotations(dataset, ep_name)
            for seg in annotations:
                total_frames += seg["end_frame"] - seg["start_frame"] + 1

        _export_tasks[task_id] = {"status": "processing", "progress": 0, "total": total_frames, "result": None}

        success_transitions = []
        failure_transitions = []
        done = 0

        for ep_name in annotated_episodes:
            annotations = list_annotations(dataset, ep_name)
            for seg in annotations:
                for frame in range(seg["start_frame"], seg["end_frame"] + 1):
                    transition = _build_transition(
                        dataset, ep_name, frame, seg["label"], camera_mapping, crops
                    )
                    if seg["label"] == 1:
                        success_transitions.append(transition)
                    else:
                        failure_transitions.append(transition)
                    done += 1
                    if done % 50 == 0:
                        _export_tasks[task_id]["progress"] = done

        _export_tasks[task_id]["progress"] = done

        # Downsample failures if ratio is set
        if max_fail_ratio > 0 and len(failure_transitions) > len(success_transitions) * max_fail_ratio:
            target = len(success_transitions) * max_fail_ratio
            indices = np.random.RandomState(42).choice(len(failure_transitions), target, replace=False)
            failure_transitions = [failure_transitions[i] for i in indices]

        EXPORT_DIR.mkdir(exist_ok=True)
        timestamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
        success_name = f"{dataset}_success_images_{timestamp}.pkl"
        failure_name = f"{dataset}_failure_images_{timestamp}.pkl"

        with open(EXPORT_DIR / success_name, "wb") as f:
            pickle.dump(success_transitions, f)
        with open(EXPORT_DIR / failure_name, "wb") as f:
            pickle.dump(failure_transitions, f)

        _export_tasks[task_id].update({
            "status": "done",
            "result": {
                "success": True,
                "success_path": success_name,
                "failure_path": failure_name,
                "success_count": len(success_transitions),
                "failure_count": len(failure_transitions),
            },
        })
    except Exception as e:
        _export_tasks[task_id] = {"status": "error", "error": str(e)}


@router.post("/{dataset}/export")
def export_dataset(dataset: str, max_fail_ratio: int = 0):
    """Start background export. max_fail_ratio: downsample failures (0=all)."""
    ds_path = main.DATA_ROOT / dataset
    if not ds_path.exists():
        raise HTTPException(status_code=404, detail="Dataset not found")

    task_id = uuid.uuid4().hex[:12]
    t = threading.Thread(target=_run_export, args=(dataset, task_id, max_fail_ratio), daemon=True)
    t.start()
    return {"task_id": task_id}


@router.get("/{dataset}/export/status/{task_id}")
def export_status(dataset: str, task_id: str):
    """Poll export progress."""
    task = _export_tasks.get(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    return task


@router.get("/{dataset}/export/download/{filename}")
def download_export(dataset: str, filename: str):
    """Download an exported pickle file."""
    filepath = EXPORT_DIR / filename
    if not filepath.exists():
        raise HTTPException(status_code=404, detail="Export file not found")
    return FileResponse(filepath, media_type="application/octet-stream", filename=filename)


@router.post("/{dataset}/export/copy-to-hilserl")
def copy_to_hilserl(dataset: str, body: dict):
    """Copy exported pickle files to a hilserl experiment's classifier_data/ directory."""
    success_path = EXPORT_DIR / body.get("success_path", "")
    failure_path = EXPORT_DIR / body.get("failure_path", "")
    exp_name = body.get("exp_name", dataset)

    if not success_path.exists() and not failure_path.exists():
        raise HTTPException(status_code=404, detail="Export files not found")

    # Find hilserl root relative to backend dir: ../../hilserl
    hilserl_root = Path(__file__).resolve().parent.parent.parent.parent / "hilserl"
    target_dir = hilserl_root / "examples" / "experiments" / exp_name / "classifier_data"
    target_dir.mkdir(parents=True, exist_ok=True)

    copied = []
    for src in [success_path, failure_path]:
        if src.exists():
            dst = target_dir / src.name
            dst.write_bytes(src.read_bytes())
            copied.append(str(dst))

    return {"ok": True, "target": str(target_dir), "copied": copied}
