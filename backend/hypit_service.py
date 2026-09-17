"""
Hypit Service - Video-as-Code (SVML) Engine for ShortsCraft
Parses, generates, and converts Speech Video Markup Language (SVML) into ShortsCraft timelines.
"""

import re
import os
import xml.etree.ElementTree as ET
from typing import Dict, List, Any, Optional

VIRAL_TEMPLATES = [
    {
        "id": "viral-ranking",
        "title": "Top 3 Ranked Countdown",
        "description": "High retention countdown template with instant hook and kinetic pacing.",
        "svml": """<svml>
  <Meta title="Top 3 Ranked" aspectRatio="9:16" duration="30" />
  <Script>
    <Line id="1" character="Host" voice="adam">Stop scrolling! Here are 3 things you must know today.</Line>
    <Line id="2" character="Host" voice="adam">Number 3 will completely blow your mind.</Line>
    <Line id="3" character="Host" voice="adam">Number 2 is the secret top creators never tell you.</Line>
    <Line id="4" character="Host" voice="adam">And Number 1 is changing the whole game right now.</Line>
  </Script>
  <MediaTrack>
    <Media id="m1" type="b-roll" src="hook_visual.mp4" anchor="Stop scrolling" />
    <Media id="m2" type="motion_graphic" graphic="sparkles" anchor="blow your mind" />
    <Media id="m3" type="b-roll" src="reveal.mp4" anchor="changing the whole game" />
  </MediaTrack>
  <CaptionTrack preset="hormozi" highlightColor="#FFE600" fontSize="38" />
</svml>"""
    },
    {
        "id": "problem-solution",
        "title": "Hook, Problem & Solution",
        "description": "Standard UGC format that hooks in the first 2 seconds, explains the pain point, and presents the solution.",
        "svml": """<svml>
  <Meta title="Problem & Solution UGC" aspectRatio="9:16" duration="25" />
  <Script>
    <Line id="1" character="Narrator" voice="antoni">If you struggle with video editing, stop doing it manually.</Line>
    <Line id="2" character="Narrator" voice="antoni">Most people waste 5 hours cutting clips and syncing subtitles.</Line>
    <Line id="3" character="Narrator" voice="antoni">Here is how AI agents automate the entire pipeline in 60 seconds.</Line>
  </Script>
  <MediaTrack>
    <Media id="m1" type="face" src="talking_head.mp4" anchor="struggle with" />
    <Media id="m2" type="b-roll" src="frustrated_editor.mp4" anchor="waste 5 hours" />
    <Media id="m3" type="screen_demo" src="software_demo.mp4" anchor="in 60 seconds" />
  </MediaTrack>
  <CaptionTrack preset="glow" highlightColor="#00FFCC" fontSize="42" />
</svml>"""
    },
    {
        "id": "myth-buster",
        "title": "Myth Buster / Contrarian Take",
        "description": "Strong contrarian hook that challenges common beliefs to drive high watch time.",
        "svml": """<svml>
  <Meta title="Contrarian Myth" aspectRatio="9:16" duration="20" />
  <Script>
    <Line id="1" character="Host" voice="rachel">Everything you were told about viral algorithms is completely wrong.</Line>
    <Line id="2" character="Host" voice="rachel">It is not about hashtags or posting at 3 PM.</Line>
    <Line id="3" character="Host" voice="rachel">It all comes down to average percentage viewed in the first 3 seconds.</Line>
  </Script>
  <MediaTrack>
    <Media id="m1" type="motion_graphic" graphic="alert" anchor="completely wrong" />
    <Media id="m2" type="b-roll" src="charts_analytics.mp4" anchor="first 3 seconds" />
  </MediaTrack>
  <CaptionTrack preset="kinetic_bold" highlightColor="#FF3366" fontSize="40" />
</svml>"""
    }
]


def parse_svml(svml_content: str) -> Dict[str, Any]:
    """Parse SVML XML markup into structured Python dictionary."""
    clean_xml = svml_content.strip()
    # Normalize common wrappers if missing
    if not clean_xml.startswith("<svml>"):
        clean_xml = f"<svml>{clean_xml}</svml>"

    try:
        root = ET.fromstring(clean_xml)
    except ET.ParseError as e:
        # Fallback regex parser if XML has minor syntax flaws
        return _parse_svml_regex(clean_xml, error_str=str(e))

    meta_elem = root.find("Meta")
    meta = {
        "title": meta_elem.get("title", "Untitled SVML Video") if meta_elem is not None else "Untitled SVML Video",
        "aspectRatio": meta_elem.get("aspectRatio", "9:16") if meta_elem is not None else "9:16",
        "duration": float(meta_elem.get("duration", 30)) if meta_elem is not None else 30.0,
    }

    script_lines: List[Dict[str, Any]] = []
    script_elem = root.find("Script")
    if script_elem is not None:
        for line in script_elem.findall("Line"):
            script_lines.append({
                "id": line.get("id", str(len(script_lines) + 1)),
                "character": line.get("character", "Narrator"),
                "voice": line.get("voice", "default"),
                "text": (line.text or "").strip()
            })

    media_items: List[Dict[str, Any]] = []
    media_elem = root.find("MediaTrack")
    if media_elem is not None:
        for media in media_elem.findall("Media"):
            media_items.append({
                "id": media.get("id", str(len(media_items) + 1)),
                "type": media.get("type", "b-roll"),
                "src": media.get("src", ""),
                "anchor": media.get("anchor", ""),
                "graphic": media.get("graphic", "")
            })

    caption_elem = root.find("CaptionTrack")
    caption = {
        "preset": caption_elem.get("preset", "hormozi") if caption_elem is not None else "hormozi",
        "highlightColor": caption_elem.get("highlightColor", "#FFE600") if caption_elem is not None else "#FFE600",
        "fontSize": int(caption_elem.get("fontSize", 36)) if caption_elem is not None else 36
    }

    return {
        "meta": meta,
        "script": script_lines,
        "media": media_items,
        "caption": caption,
        "valid": True
    }


def _parse_svml_regex(content: str, error_str: str) -> Dict[str, Any]:
    """Graceful regex parser for non-strict SVML syntax."""
    title_m = re.search(r'<Meta[^>]*title=["\']([^"\']+)["\']', content)
    ratio_m = re.search(r'<Meta[^>]*aspectRatio=["\']([^"\']+)["\']', content)
    dur_m = re.search(r'<Meta[^>]*duration=["\']([^"\']+)["\']', content)

    meta = {
        "title": title_m.group(1) if title_m else "Parsed SVML Video",
        "aspectRatio": ratio_m.group(1) if ratio_m else "9:16",
        "duration": float(dur_m.group(1)) if dur_m else 30.0
    }

    lines: List[Dict[str, Any]] = []
    line_matches = re.finditer(r'<Line([^>]*)>(.*?)</Line>', content, re.DOTALL)
    for idx, lm in enumerate(line_matches):
        attrs = lm.group(1)
        text = lm.group(2).strip()
        char_m = re.search(r'character=["\']([^"\']+)["\']', attrs)
        voice_m = re.search(r'voice=["\']([^"\']+)["\']', attrs)
        lines.append({
            "id": str(idx + 1),
            "character": char_m.group(1) if char_m else "Narrator",
            "voice": voice_m.group(1) if voice_m else "default",
            "text": text
        })

    return {
        "meta": meta,
        "script": lines,
        "media": [],
        "caption": {"preset": "hormozi", "highlightColor": "#FFE600", "fontSize": 36},
        "valid": True,
        "warning": f"Parsed using regex fallback: {error_str}"
    }


def generate_svml_from_prompt(prompt: str, style: str = "viral-ranking") -> Dict[str, Any]:
    """Generate SVML markup given a topic or prompt using a structured template."""
    chosen_template = next((t for t in VIRAL_TEMPLATES if t["id"] == style), VIRAL_TEMPLATES[0])
    
    # Adapt template content to user prompt
    adapted_svml = f"""<svml>
  <Meta title="{prompt[:40]}" aspectRatio="9:16" duration="25" />
  <Script>
    <Line id="1" character="Host" voice="adam">Here is the truth about {prompt}.</Line>
    <Line id="2" character="Host" voice="adam">Most people get this completely backwards.</Line>
    <Line id="3" character="Host" voice="adam">Here are the exact 3 steps you need to follow right now.</Line>
  </Script>
  <MediaTrack>
    <Media id="m1" type="b-roll" src="topic_hook.mp4" anchor="{prompt[:20]}" />
    <Media id="m2" type="motion_graphic" graphic="highlight" anchor="completely backwards" />
    <Media id="m3" type="face" src="narrator.mp4" anchor="exact 3 steps" />
  </MediaTrack>
  <CaptionTrack preset="hormozi" highlightColor="#FFE600" fontSize="38" />
</svml>"""

    parsed = parse_svml(adapted_svml)
    return {
        "svml": adapted_svml,
        "parsed": parsed
    }


def svml_to_shortscraft_timeline(svml_dict: Dict[str, Any]) -> Dict[str, Any]:
    """Convert parsed SVML into timeline segments and subtitle blocks for ShortsCraft."""
    script = svml_dict.get("script", [])
    duration = svml_dict.get("meta", {}).get("duration", 30.0)
    
    # Calculate word timestamps based on semantic words
    segments = []
    total_lines = len(script)
    line_dur = duration / max(total_lines, 1)
    
    current_time = 0.0
    for idx, line in enumerate(script):
        start = current_time
        end = start + line_dur
        segments.append({
            "index": idx,
            "speaker": line.get("character", "Narrator"),
            "start": round(start, 2),
            "end": round(end, 2),
            "text": line.get("text", ""),
            "duration": round(end - start, 2)
        })
        current_time = end

    return {
        "title": svml_dict.get("meta", {}).get("title", "SVML Project"),
        "aspectRatio": svml_dict.get("meta", {}).get("aspectRatio", "9:16"),
        "duration": duration,
        "segments": segments,
        "captionStyle": svml_dict.get("caption", {}),
        "mediaTrack": svml_dict.get("media", [])
    }

