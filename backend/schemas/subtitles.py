from typing import Optional, List, Dict, Any, Union
from pydantic import BaseModel, Field


# --- Subtitle & Caption Schemas ---

class CaptionWordIn(BaseModel):
    """One user-edited caption word, clip-relative ms — the same shape the
    /transcript endpoint hands the subtitle modal."""
    text: str
    startMs: int
    endMs: int


class SubtitleWord(BaseModel):
    """Single rendered word in a caption phrase with visual styling & coordinates."""
    text: str
    startMs: int
    endMs: int
    x: float
    y: float
    width: float
    fontSize: float
    color: str
    borderColor: Optional[str] = "#000000"
    borderWidth: Optional[float] = 2.0
    shadow: Optional[float] = 0.0
    shadowColor: Optional[str] = "#000000"
    font: Optional[str] = "Arial"
    rotation: Optional[float] = 0.0
    decoration: Optional[str] = "none"
    emphasis: Optional[bool] = False
    styleVariant: Optional[str] = "default"
    layer: Optional[int] = 1


class CaptionPhrase(BaseModel):
    """A temporal group of words rendered together."""
    startMs: int
    endMs: int
    variant: Optional[str] = "default"
    captionSide: Optional[str] = None
    words: List[SubtitleWord] = Field(default_factory=list)


class CaptionRenderPlan(BaseModel):
    """Complete geometry and timeline plan for dynamic kinetic caption rendering."""
    width: int = 1080
    height: int = 1920
    fontFamily: str = "Arial"
    borderColor: str = "#000000"
    borderWidth: float = 2.0
    background: str = "#000000"
    backgroundOpacity: float = 0.0
    styleMode: str = "dynamic"
    phrases: List[CaptionPhrase] = Field(default_factory=list)


class SubtitleRequest(BaseModel):
    job_id: str
    clip_index: int
    position: str = "bottom"  # top, middle, bottom
    font_size: int = 16
    font_name: str = "Verdana"
    font_color: str = "#FFFFFF"
    border_color: str = "#000000"
    border_width: int = 2
    bg_color: str = "#000000"
    bg_opacity: float = 0.0
    style: str = "classic"  # classic (uniform color) or karaoke (word highlight)
    highlight_color: str = "#FFD700"
    effect: str = "none"  # none | glow | pop | box | dynamic (karaoke only)
    base_opacity: float = 1.0  # opacity of non-active words (dimmed modern look)
    uppercase: bool = False
    input_filename: Optional[str] = None
    words: Optional[List[CaptionWordIn]] = None


class RemoveSubtitlesRequest(BaseModel):
    job_id: str
    clip_index: int
    input_filename: Optional[str] = None


class SubtitleResponse(BaseModel):
    success: bool
    new_video_url: str
    plan: Optional[CaptionRenderPlan] = None
