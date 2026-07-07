"""Dataset-level config: keys, crop, export mapping — unified in one JSON."""
import json
import re

from fastapi import APIRouter, Request
from pydantic import BaseModel

from database import get_config, set_config, init_config_table

router = APIRouter(prefix="/api/datasets", tags=["config"])

DEFAULT_CONFIG = {
    "classifier_keys": ["wrist1_classifier", "side1_classifier"],
    "image_keys": ["wrist1_policy", "side1_policy"],
    "proprio_keys": ["tcp_pose", "tcp_vel", "tcp_force", "tcp_torque", "gripper_pose"],
    "key_mapping": {
        "RealSense_head": "side1_classifier",
        "RealSense_wrist": "wrist1_classifier",
    },
    "crops": {},
}


class ConfigBody(BaseModel):
    config: dict


def get_dataset_config(dataset: str) -> dict:
    """Get full config, merged with defaults."""
    init_config_table()
    saved = get_config(dataset)
    if saved:
        return {**DEFAULT_CONFIG, **json.loads(saved)}
    return dict(DEFAULT_CONFIG)


def save_dataset_config(dataset: str, cfg: dict):
    init_config_table()
    set_config(dataset, json.dumps(cfg))


# ── Full config ────────────────────────────────────────────────────

@router.get("/{dataset}/config")
def read_config(dataset: str):
    return get_dataset_config(dataset)


@router.put("/{dataset}/config")
def write_config(dataset: str, body: ConfigBody):
    save_dataset_config(dataset, body.config)
    return {"ok": True}


# ── Key mapping (convenience) ──────────────────────────────────────

@router.get("/{dataset}/keys")
def read_keys(dataset: str):
    cfg = get_dataset_config(dataset)
    return cfg.get("key_mapping", {})


@router.put("/{dataset}/keys")
def write_keys(dataset: str, body: dict):
    cfg = get_dataset_config(dataset)
    cfg["key_mapping"] = body
    save_dataset_config(dataset, cfg)
    return {"ok": True}


# ── Crop in hilserl slice format ───────────────────────────────────

@router.get("/{dataset}/crop")
def read_crops(dataset: str):
    """Return crops in [y1,y2,x1,x2] format."""
    cfg = get_dataset_config(dataset)
    return cfg.get("crops", {})


@router.put("/{dataset}/crop/{camera}")
async def write_crop(dataset: str, camera: str, request: Request):
    """Accept [y1,y2,x1,x2] array, store directly."""
    body = await request.json()
    cfg = get_dataset_config(dataset)
    crops = cfg.get("crops", {})
    crops[camera] = body
    cfg["crops"] = crops
    save_dataset_config(dataset, cfg)
    return {"ok": True}


# ── Hilserl format export ──────────────────────────────────────────

@router.get("/{dataset}/crop/hilserl")
def export_crop_hilserl(dataset: str):
    cfg = get_dataset_config(dataset)
    crops = cfg.get("crops", {})
    result = {}
    for cam, c in crops.items():
        if isinstance(c, list) and len(c) == 4 and c[2] < c[3]:
            km = cfg.get("key_mapping", {})
            export_key = km.get(cam, cam)
            result[export_key] = f"lambda img: img[{c[0]}:{c[1]}, {c[2]}:{c[3]}]"
    return result


@router.get("/{dataset}/crop/hilserl/block")
def export_crop_block(dataset: str):
    """Return IMAGE_CROP = { ... } as plain text."""
    crops_dict = export_crop_hilserl(dataset)
    lines = [f'    "{k}": {v},' for k, v in crops_dict.items()]
    return {"text": "IMAGE_CROP = {\n" + "\n".join(lines) + "\n}" if lines else ""}


# ── Hilserl import ─────────────────────────────────────────────────

@router.post("/{dataset}/config/import")
def import_hilserl_config(dataset: str, body: dict):
    """Import from hilserl config: reads classifier_keys, image_keys,
    proprio_keys, REALSENSE_CAMERAS → key_mapping, IMAGE_CROP → crops."""
    text = body.get("text", "")
    cfg = get_dataset_config(dataset)

    # Parse lists: classifier_keys = [...], image_keys = [...], proprio_keys = [...]
    for key in ["classifier_keys", "image_keys", "proprio_keys"]:
        m = re.search(rf'{key}\s*=\s*\[([^\]]+)\]', text)
        if m:
            items = re.findall(r'"([^"]+)"', m.group(1))
            if items:
                cfg[key] = items

    # Parse IMAGE_CROP → crops in [y1,y2,x1,x2] format
    # Coordinates are stored as-is (user is responsible for correct values
    # matching the actual image dimensions). Edit in config dialog if needed.
    crop_block = re.search(r'IMAGE_CROP\s*=\s*\{([^}]+)\}', text)
    if crop_block:
        entries = re.findall(
            r'"(\w+)"\s*:\s*(?:lambda\s+img\s*:\s*)?img\[(\d+)\s*:\s*(\d+)\s*,\s*(\d+)\s*:\s*(\d+)\]',
            crop_block.group(1),
        )
        crops = cfg.get("crops", {})
        mapping = cfg.get("key_mapping", {})
        for key, y1, y2, x1, x2 in entries:
            y1, y2, x1, x2 = map(int, [y1, y2, x1, x2])
            cam = None
            for raw, ek in mapping.items():
                if ek == key:
                    cam = raw
                    break
            if cam:
                crops[cam] = [y1, y2, x1, x2]
        cfg["crops"] = crops

    save_dataset_config(dataset, cfg)
    return {"ok": True}
