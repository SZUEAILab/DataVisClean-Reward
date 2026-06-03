"""Pydantic models for the Classifier Data Selector API."""
from __future__ import annotations

from datetime import datetime
from typing import Optional

from pydantic import BaseModel


class DatasetInfo(BaseModel):
    name: str
    episode_count: int
    annotated_count: int
    total_frames: int
    cameras: list[str]


class EpisodeInfo(BaseModel):
    name: str
    dataset: str
    frame_count: int
    cameras: list[str]              # original camera names (e.g. RealSense_head)
    camera_mapping: dict[str, str]   # original -> classifier key
    annotated_count: int             # number of frames covered by annotations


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
    annotated_episodes: list[str]


class ExportResult(BaseModel):
    success: bool
    success_path: str
    failure_path: str
    success_count: int
    failure_count: int
