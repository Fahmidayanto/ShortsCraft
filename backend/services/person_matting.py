"""Windowed person matting for OPT 18 behind-head depth masking.

Fail-open: any missing dependency, timeout, or failure returns an empty result
so the clip still renders (cue is downgraded by the caller).
"""

import json
import os
import shutil
import subprocess
from typing import Any, Dict, List, Optional


def matting_enabled() -> bool:
    return os.environ.get("MOTION_ENABLE_BEHIND_HEAD", "").strip().lower() in ("1", "true", "yes")


def _has_cuda() -> bool:
    try:
        import torch  # type: ignore
        return bool(torch.cuda.is_available())
    except Exception:
        return False


def _has_mediapipe() -> bool:
    try:
        import mediapipe  # type: ignore  # noqa: F401
        return True
    except Exception:
        return False


def _find_yolo_seg_model() -> Optional[str]:
    env_model = os.environ.get("MOTION_YOLO_SEG_MODEL", "").strip()
    if env_model and os.path.isfile(env_model):
        return env_model
    backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    root_dir = os.path.dirname(backend_dir)
    search_dirs = [os.getcwd(), backend_dir, root_dir, os.path.join(backend_dir, "models")]
    for name in ("yolo11n-seg.pt", "yolov8n-seg.pt"):
        for directory in search_dirs:
            candidate = os.path.join(directory, name)
            if os.path.isfile(candidate):
                return candidate
    return None


def _yolo_seg_available() -> bool:
    if _find_yolo_seg_model() is None:
        return False
    try:
        import ultralytics  # type: ignore  # noqa: F401
        return True
    except Exception:
        return False


def resolve_engine() -> str:
    requested = os.environ.get("MOTION_MATTING_ENGINE", "auto").strip().lower()
    if requested == "yolo_seg":
        if _yolo_seg_available():
            return "yolo_seg"
        return "mediapipe" if _has_mediapipe() else "none"
    if requested == "rvm":
        return "mediapipe" if _has_mediapipe() else "none"
    if requested == "mediapipe":
        return "mediapipe" if _has_mediapipe() else "none"
    if _has_cuda() and _yolo_seg_available():
        return "yolo_seg"
    if _has_mediapipe():
        return "mediapipe"
    return "none"


def _smooth_mask(prev, mask, alpha=0.7):
    try:
        import numpy as np  # type: ignore
        if prev is None:
            return mask, mask.astype("float32")
        out = alpha * mask.astype("float32") + (1.0 - alpha) * prev
        return np.clip(out, 0, 255).astype("uint8"), out
    except Exception:
        return mask, None


def _segment_frame(frame, engine: str, segmenter=None):
    if segmenter is None:
        return None
    try:
        import numpy as np  # type: ignore
        import cv2  # type: ignore
    except Exception:
        return None
    h, w = frame.shape[:2]
    if engine == "yolo_seg":
        try:
            preds = segmenter.predict(frame, classes=[0], verbose=False)
            if not preds:
                return None
            result = preds[0]
            masks_obj = getattr(result, "masks", None)
            mask_data = getattr(masks_obj, "data", None) if masks_obj is not None else None
            if mask_data is None:
                return None
            if hasattr(mask_data, "detach"):
                mask_data = mask_data.detach().cpu().numpy()
            else:
                mask_data = np.asarray(mask_data)
            if mask_data.size == 0 or mask_data.ndim < 2:
                return None
            if mask_data.ndim == 3:
                boxes = getattr(result, "boxes", None)
                cls_arr = getattr(boxes, "cls", None) if boxes is not None else None
                if cls_arr is not None:
                    if hasattr(cls_arr, "detach"):
                        cls_arr = cls_arr.detach().cpu().numpy()
                    else:
                        cls_arr = np.asarray(cls_arr)
                    person_indices = [i for i, cls_id in enumerate(cls_arr) if int(cls_id) == 0]
                    if not person_indices:
                        return None
                    mask_2d = np.max(mask_data[person_indices], axis=0)
                else:
                    mask_2d = np.max(mask_data, axis=0)
            else:
                mask_2d = mask_data
            mask = (np.clip(mask_2d, 0, 1) * 255).astype("uint8")
            if mask.shape[1] != w or mask.shape[0] != h:
                mask = cv2.resize(mask, (w, h))
            return cv2.GaussianBlur(mask, (5, 5), 0)
        except Exception:
            return None
    if engine == "mediapipe":
        try:
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            res = segmenter.process(rgb)
            mask = getattr(res, "segmentation_mask", None)
            if mask is None:
                return None
            mask = (np.clip(mask, 0, 1) * 255).astype("uint8")
            mask = cv2.resize(mask, (w, h))
            return cv2.GaussianBlur(mask, (5, 5), 0)
        except Exception:
            return None
    return None


def _head_box_from_mask(mask, width=1080, height=1920) -> Dict[str, float]:
    try:
        import numpy as np  # type: ignore
        ys, xs = np.where(mask > 32)
        if len(xs) == 0:
            raise ValueError("empty mask")
        top = float(ys.min()) / mask.shape[0] * height
        raw_bottom = float(ys.max()) / mask.shape[0] * height
        bottom = min(raw_bottom, top + height * 0.28)
        cx = float(xs.mean()) / mask.shape[1] * width
        return {
            "top": round(top, 2),
            "bottom": round(bottom, 2),
            "center_x": round(cx, 2),
            "y": round(top, 2),
            "height": round(bottom - top, 2),
        }
    except Exception:
        return {
            "top": round(height * 0.22, 2),
            "bottom": round(height * 0.44, 2),
            "center_x": round(width * 0.5, 2),
            "y": round(height * 0.22, 2),
            "height": round(height * 0.22, 2),
        }


def run_windowed_matting(video_path: Optional[str], windows: List[Any], output_dir: str,
                         fps: int = 30, width: int = 1080, height: int = 1920) -> Dict[str, Any]:
    """Generate grayscale alpha matte PNG sequences for each cue window."""
    if not windows:
        return {}
    if not video_path or not os.path.isfile(video_path):
        return {}
    try:
        import cv2  # type: ignore
        import numpy as np  # type: ignore
    except Exception:
        return {}
    engine = resolve_engine()
    if engine == "none":
        return {}
    segmenter = None
    if engine == "yolo_seg":
        model_path = _find_yolo_seg_model()
        if model_path:
            try:
                from ultralytics import YOLO  # type: ignore
                segmenter = YOLO(model_path)
            except Exception:
                segmenter = None
        if segmenter is None:
            engine = "mediapipe" if _has_mediapipe() else "none"
    if engine == "mediapipe" and segmenter is None:
        try:
            import mediapipe as mp  # type: ignore
            segmenter = mp.solutions.selfie_segmentation.SelfieSegmentation(model_selection=1)
        except Exception:
            segmenter = None
    if segmenter is None or engine == "none":
        return {}
    results: Dict[str, Any] = {}
    os.makedirs(output_dir, exist_ok=True)
    cap = None
    try:
        cap = cv2.VideoCapture(video_path)
        if not cap.isOpened():
            return {}
        cap_fps = cap.get(cv2.CAP_PROP_FPS) or fps or 30
        for item in windows:
            try:
                if isinstance(item, dict):
                    cue_id = str(item.get("cue_id") or item.get("id") or f"cue_{len(results)}")
                    start = float(item.get("start") or 0.0)
                    end = float(item.get("end") or (start + float(item.get("duration") or 0.0)))
                else:
                    cue_id, start, end = str(item[0]), float(item[1]), float(item[2])
                if end <= start:
                    continue
                cue_dir = os.path.join(output_dir, cue_id)
                os.makedirs(cue_dir, exist_ok=True)
                cap.set(cv2.CAP_PROP_POS_MSEC, max(0.0, start * 1000.0))
                total = max(1, int(round((end - start) * (fps or cap_fps))))
                prev_float = None
                head_box = None
                for idx in range(total):
                    ok, frame = cap.read()
                    if not ok or frame is None:
                        break
                    mask = _segment_frame(frame, engine, segmenter)
                    if mask is None:
                        mask = np.zeros(frame.shape[:2], dtype="uint8")
                    mask, prev_float = _smooth_mask(prev_float, mask)
                    if frame.shape[1] != width or frame.shape[0] != height:
                        mask = cv2.resize(mask, (width, height))
                    if head_box is None:
                        head_box = _head_box_from_mask(mask, width, height)
                    cv2.imwrite(os.path.join(cue_dir, f"f{idx:05d}.png"), mask)
                if head_box is None or not os.path.isfile(os.path.join(cue_dir, "f00000.png")):
                    shutil.rmtree(cue_dir, ignore_errors=True)
                    continue
                meta = {
                    "cue_id": cue_id,
                    "engine": engine,
                    "fps": fps,
                    "start": start,
                    "end": end,
                    "frames": total,
                    "matte_path": os.path.join(cue_dir, "f%05d.png"),
                    "head_box": head_box,
                }
                with open(os.path.join(cue_dir, "meta.json"), "w", encoding="utf-8") as handle:
                    json.dump(meta, handle, indent=2)
                results[cue_id] = meta
            except Exception:
                continue
    except Exception:
        return results
    finally:
        if cap is not None:
            try:
                cap.release()
            except Exception:
                pass
        if segmenter is not None and hasattr(segmenter, "close"):
            try:
                segmenter.close()
            except Exception:
                pass
    return results
