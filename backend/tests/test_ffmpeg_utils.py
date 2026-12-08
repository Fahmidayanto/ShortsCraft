import os
import pytest
from pipeline import ffmpeg_utils


def test_qsv_available_returns_bool():
    res = ffmpeg_utils.qsv_available()
    assert isinstance(res, bool)


def test_video_encode_args_with_qsv(monkeypatch):
    ffmpeg_utils.reset_encoder_cache()
    monkeypatch.setenv("FFMPEG_ENCODER", "qsv")
    args = ffmpeg_utils.video_encode_args(ffmpeg_utils.QUALITY)
    
    if ffmpeg_utils.qsv_available():
        assert "-c:v" in args
        assert "h264_qsv" in args
        assert "-global_quality" in args
        assert "23" in args
        assert "-pix_fmt" in args
        assert "nv12" in args
    else:
        assert "libx264" in args


def test_video_encode_args_with_x264(monkeypatch):
    ffmpeg_utils.reset_encoder_cache()
    monkeypatch.setenv("FFMPEG_ENCODER", "x264")
    args = ffmpeg_utils.video_encode_args(ffmpeg_utils.QUALITY)
    assert "-c:v" in args
    assert "libx264" in args
    assert "-crf" in args
    assert "18" in args


def test_video_encode_args_with_auto(monkeypatch):
    ffmpeg_utils.reset_encoder_cache()
    monkeypatch.setenv("FFMPEG_ENCODER", "auto")
    args = ffmpeg_utils.video_encode_args(ffmpeg_utils.DELIVERY)
    assert "-c:v" in args
    if ffmpeg_utils.nvenc_available():
        assert "h264_nvenc" in args
    elif ffmpeg_utils.qsv_available():
        assert "h264_qsv" in args
        assert "27" in args
    else:
        assert "libx264" in args

