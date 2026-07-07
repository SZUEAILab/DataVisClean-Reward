# backend/config.py
import os
from pathlib import Path
DATA_ROOT = Path(os.getenv("DATA_ROOT", ""))
DEFAULT_CAMERA_MAPPING = {
    "RealSense_head": "side1_classifier",
    "RealSense_wrist": "wrist1_classifier"
}