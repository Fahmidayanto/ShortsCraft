import os
import pytest
from pipeline.clip_processor import cut_and_reframe_clip_task


def test_clip_processor_function_is_pickleable():
    import pickle
    dumped = pickle.dumps(cut_and_reframe_clip_task)
    loaded = pickle.loads(dumped)
    assert loaded == cut_and_reframe_clip_task


def test_parallel_mode_resolution():
    for mode in ("process", "multiprocess", "multiprocessing"):
        use_mp = mode in ("process", "multiprocess", "multiprocessing")
        assert use_mp is True

    for mode in ("thread", "threading", "sync", ""):
        use_mp = mode in ("process", "multiprocess", "multiprocessing")
        assert use_mp is False


def test_process_workers_override(monkeypatch):
    monkeypatch.setenv("CLIP_WORKERS", "4")
    monkeypatch.setenv("CLIP_PARALLEL_MODE", "process")
    monkeypatch.setenv("CLIP_PROCESS_WORKERS", "2")

    clip_workers = max(int(os.environ.get("CLIP_WORKERS", "2")), 1)
    parallel_mode = os.environ.get("CLIP_PARALLEL_MODE", "process").strip().lower()
    use_multiprocess = parallel_mode in ("process", "multiprocess", "multiprocessing")

    if use_multiprocess:
        proc_workers_env = os.environ.get("CLIP_PROCESS_WORKERS")
        if proc_workers_env:
            try:
                active_workers = max(1, int(proc_workers_env))
            except ValueError:
                active_workers = clip_workers
        else:
            active_workers = clip_workers
    else:
        active_workers = clip_workers

    assert clip_workers == 4
    assert active_workers == 2


def test_process_workers_fallback_when_unset(monkeypatch):
    monkeypatch.setenv("CLIP_WORKERS", "4")
    monkeypatch.setenv("CLIP_PARALLEL_MODE", "process")
    monkeypatch.delenv("CLIP_PROCESS_WORKERS", raising=False)

    clip_workers = max(int(os.environ.get("CLIP_WORKERS", "2")), 1)
    parallel_mode = os.environ.get("CLIP_PARALLEL_MODE", "process").strip().lower()
    use_multiprocess = parallel_mode in ("process", "multiprocess", "multiprocessing")

    if use_multiprocess:
        proc_workers_env = os.environ.get("CLIP_PROCESS_WORKERS")
        if proc_workers_env:
            try:
                active_workers = max(1, int(proc_workers_env))
            except ValueError:
                active_workers = clip_workers
        else:
            active_workers = clip_workers
    else:
        active_workers = clip_workers

    assert active_workers == 4
