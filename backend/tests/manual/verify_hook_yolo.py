import os
import sys

# Ensure backend directory is in sys.path
backend_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from engine.hooks import detect_head_safe_boundary
from pipeline.dynamic_captions import _format_remotion_hook


def main():
    test_video = r"B:\Project AI video\ShortsCraft\backend\output\aee7265f-ef91-4d91-a64f-03bc925f91a0\5_Kesalahan_Uang_Yang_Bisa_Menghancurkan_Hidup_Lu_clip_2.mp4"
    print(f"🔍 Testing video: {test_video}")
    if not os.path.exists(test_video):
        print(f"❌ Video not found at {test_video}")
        sys.exit(1)

    # 1. Test direct head boundary detection
    print("\n--- 1. Testing detect_head_safe_boundary ---")
    min_head_y = detect_head_safe_boundary(test_video, max_sec=3.0, video_height=1920)
    print(f"   Detected min_head_y: {min_head_y} px (on 1920 canvas)")
    assert min_head_y is not None, "Failed: min_head_y should not be None"
    assert min_head_y > 0, "Failed: min_head_y should be positive"

    # 2. Test _format_remotion_hook with video_path
    print("\n--- 2. Testing _format_remotion_hook with video_path ---")
    hook_config = {
        "text": "5 KESALAHAN UANG! 💸",
        "position": "top",
        "style": "classic"
    }
    formatted = _format_remotion_hook(hook_config, video_path=test_video, height=1920)
    print(f"   Formatted hook config: {formatted}")
    assert formatted is not None, "Formatted hook config is None"
    assert "topPercent" in formatted, "topPercent missing from formatted config"
    top_percent = formatted["topPercent"]
    print(f"   Calculated topPercent: {top_percent}%")
    assert 4.0 <= top_percent <= 8.0, f"topPercent {top_percent}% outside safe range [4.0%, 8.0%]"

    # 3. Test fallback behavior without video_path
    print("\n--- 3. Testing fallback behavior without video_path ---")
    fallback_formatted = _format_remotion_hook(hook_config, video_path=None, height=1920)
    print(f"   Fallback formatted config: {fallback_formatted}")
    assert fallback_formatted["topPercent"] == 7.0, f"Expected fallback 7.0, got {fallback_formatted['topPercent']}"

    # 4. Test non-top position
    print("\n--- 4. Testing non-top position ---")
    bottom_config = {
        "text": "5 KESALAHAN UANG! 💸",
        "position": "bottom",
        "style": "classic"
    }
    bottom_formatted = _format_remotion_hook(bottom_config, video_path=test_video, height=1920)
    print(f"   Bottom formatted config: {bottom_formatted}")
    assert "topPercent" not in bottom_formatted, "topPercent should not be present for bottom hook"

    print("\n✅ All YOLO & MediaPipe dynamic hook tests PASSED successfully!")


if __name__ == "__main__":
    main()

