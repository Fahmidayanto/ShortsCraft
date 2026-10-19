"""
Hypit REST Router for ShortsCraft
Exposes endpoints to interact with SVML projects, generate viral video scripts,
and convert SVML structures into ShortsCraft timelines.
"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Optional, Dict, Any, List
import services.hypit_service as hypit_service

router = APIRouter(prefix="/api/hypit", tags=["hypit"])


class ParseSvmlRequest(BaseModel):
    svml: str


class GenerateSvmlRequest(BaseModel):
    prompt: str
    style: Optional[str] = "viral-ranking"


class TimelineConvertRequest(BaseModel):
    svml: str


@router.get("/templates")
async def get_templates():
    """Retrieve curated viral video templates defined in SVML."""
    return {
        "success": True,
        "templates": hypit_service.VIRAL_TEMPLATES
    }


@router.post("/parse")
async def parse_svml_endpoint(req: ParseSvmlRequest):
    """Parse raw SVML text into structured components."""
    if not req.svml or not req.svml.strip():
        raise HTTPException(status_code=400, detail="SVML content cannot be empty")
    
    parsed = hypit_service.parse_svml(req.svml)
    return {
        "success": True,
        "data": parsed
    }


@router.post("/generate")
async def generate_svml_endpoint(req: GenerateSvmlRequest):
    """Generate SVML markup based on user prompt and selected style."""
    if not req.prompt or not req.prompt.strip():
        raise HTTPException(status_code=400, detail="Prompt cannot be empty")

    result = hypit_service.generate_svml_from_prompt(req.prompt, req.style or "viral-ranking")
    return {
        "success": True,
        "svml": result["svml"],
        "parsed": result["parsed"]
    }


@router.post("/timeline")
async def convert_to_timeline_endpoint(req: TimelineConvertRequest):
    """Convert SVML into ShortsCraft timeline format."""
    if not req.svml or not req.svml.strip():
        raise HTTPException(status_code=400, detail="SVML content cannot be empty")

    parsed = hypit_service.parse_svml(req.svml)
    timeline = hypit_service.svml_to_shortscraft_timeline(parsed)
    return {
        "success": True,
        "timeline": timeline
    }

