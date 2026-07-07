"""Pydantic models for the Classifier Data Selector API."""
from __future__ import annotations

from datetime import datetime
# 修正：导入大写 Dict、List
from typing import Optional, Dict, List

from pydantic import BaseModel


class DatasetInfo(BaseModel):
    name: str
    episode_count: int
    annotated_count: int
    total_frames: int
    cameras: List[str]
    crop_configs: Dict[str, List[float]] = {}


class EpisodeInfo(BaseModel):
    name: str
    dataset: str
    frame_count: int
    cameras: List[str]
    camera_mapping: Dict[str, str]
    annotated_count: int
    crop_configs: Dict[str, List[float]] = {}
    # 六维力：key=帧号，value=[Fx,Fy,Fz,Mx,My,Mz]
    force_6d: Dict[int, List[float]] = {}


class AnnotationSegment(BaseModel):
    id: Optional[int] = None
    dataset: str
    episode: str
    start_frame: int
    end_frame: int
    label: int                       # 1 = success, 0 = failure
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class AnnotationCreate(BaseModel):
    dataset: str
    episode: str
    start_frame: int
    end_frame: int
    label: int


class AnnotationUpdate(BaseModel):
    start_frame: Optional[int] = None
    end_frame: Optional[int] = None
    label: Optional[int] = None


class ExportInfo(BaseModel):
    dataset: str
    success_count: int
    failure_count: int
    episode_count: int
    annotated_episodes: List[str]


class ExportResult(BaseModel):
    success: bool
    success_path: str
    failure_path: str
    success_count: int
    failure_count: int