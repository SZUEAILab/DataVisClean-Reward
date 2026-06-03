"""API routes for annotation CRUD."""
from fastapi import APIRouter, HTTPException

from database import (
    list_annotations,
    create_annotation,
    update_annotation,
    delete_annotation,
)
from models import AnnotationCreate, AnnotationUpdate, AnnotationSegment

router = APIRouter(prefix="/api", tags=["annotations"])


@router.get("/datasets/{dataset}/episodes/{episode}/annotations")
def get_annotations(dataset: str, episode: str):
    """Get all annotation segments for an episode."""
    segments = list_annotations(dataset, episode)
    return segments


@router.post("/datasets/{dataset}/episodes/{episode}/annotations")
def create_annotation_segment(dataset: str, episode: str, body: AnnotationCreate):
    """Create a new annotation segment for an episode."""
    if body.start_frame > body.end_frame:
        raise HTTPException(status_code=400, detail="start_frame must be <= end_frame")
    if body.label not in (0, 1):
        raise HTTPException(status_code=400, detail="label must be 0 or 1")

    data = body.model_dump()
    # Override dataset/episode from URL path for consistency
    data["dataset"] = dataset
    data["episode"] = episode
    result = create_annotation(data)
    return result


@router.put("/annotations/{annotation_id}")
def update_annotation_segment(annotation_id: int, body: AnnotationUpdate):
    """Update an existing annotation segment."""
    if body.start_frame is not None and body.end_frame is not None and body.start_frame > body.end_frame:
        raise HTTPException(status_code=400, detail="start_frame must be <= end_frame")
    if body.label is not None and body.label not in (0, 1):
        raise HTTPException(status_code=400, detail="label must be 0 or 1")

    updates = body.model_dump(exclude_none=True)
    result = update_annotation(annotation_id, updates)
    if result is None:
        raise HTTPException(status_code=404, detail="Annotation not found")
    return result


@router.delete("/annotations/{annotation_id}")
def delete_annotation_segment(annotation_id: int):
    """Delete an annotation segment."""
    deleted = delete_annotation(annotation_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Annotation not found")
    return {"deleted": True}
