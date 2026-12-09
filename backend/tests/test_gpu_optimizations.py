import subprocess
import unittest
from unittest.mock import patch

from pipeline import ffmpeg_utils, reframe_v2


class TestGpuOptimizations(unittest.TestCase):
    def tearDown(self):
        ffmpeg_utils.reset_encoder_cache()

    def test_hwaccel_decode_args_default_empty(self):
        with patch.dict("os.environ", {"FFMPEG_HWACCEL": ""}):
            self.assertEqual(ffmpeg_utils.hwaccel_decode_args(), [])

    def test_hwaccel_decode_args_cuda_when_nvenc_available(self):
        with patch.dict("os.environ", {"FFMPEG_HWACCEL": "cuda"}):
            with patch.object(ffmpeg_utils, "nvenc_available", return_value=True):
                self.assertEqual(ffmpeg_utils.hwaccel_decode_args(), ["-hwaccel", "cuda"])
            with patch.object(ffmpeg_utils, "nvenc_available", return_value=False):
                self.assertEqual(ffmpeg_utils.hwaccel_decode_args(), [])

    def test_nvenc_preset_override_and_validation(self):
        with patch.dict("os.environ", {"FFMPEG_ENCODER": "nvenc", "FFMPEG_NVENC_PRESET": "p3"}):
            with patch.object(ffmpeg_utils, "nvenc_available", return_value=True):
                args = ffmpeg_utils.video_encode_args(ffmpeg_utils.QUALITY_FAST)
                self.assertEqual(args[args.index("-preset") + 1], "p3")

        with patch.dict("os.environ", {"FFMPEG_ENCODER": "nvenc", "FFMPEG_NVENC_PRESET": "invalid"}):
            with patch.object(ffmpeg_utils, "nvenc_available", return_value=True):
                args = ffmpeg_utils.video_encode_args(ffmpeg_utils.QUALITY_FAST)
                self.assertEqual(args[args.index("-preset") + 1], "p4")

    def test_run_with_hwaccel_falls_back_to_cpu_on_error(self):
        calls = []

        def fake_run(cmd):
            calls.append(cmd)
            if "-hwaccel" in cmd:
                raise subprocess.CalledProcessError(1, cmd)

        with patch.object(reframe_v2, "hwaccel_decode_args", return_value=["-hwaccel", "cuda"]):
            with patch.object(reframe_v2, "_run", side_effect=fake_run):
                reframe_v2._run_with_hwaccel(lambda hw: ["ffmpeg", *hw, "-i", "in.mp4", "out.mp4"])

        self.assertEqual(len(calls), 2)
        self.assertIn("-hwaccel", calls[0])
        self.assertNotIn("-hwaccel", calls[1])


if __name__ == "__main__":
    unittest.main()
