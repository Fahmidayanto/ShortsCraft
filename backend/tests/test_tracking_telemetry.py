import io
import json
from contextlib import redirect_stdout

import pytest

from pipeline.reframe_v2 import advance_preview_crop, emit_tracking_telemetry


def test_emitter_uses_real_normalized_geometry():
    output = io.StringIO()
    with redirect_stdout(output):
        emit_tracking_telemetry(
            {'clip_index': 2, 'source_start': 10.0},
            frame_number=30,
            fps=30.0,
            orig_w=1920,
            orig_h=1080,
            strategy='TRACK',
            faces=[{'track_id': 7, 'box': [480, 108, 384, 432]}],
            target_box=[480, 108, 384, 432],
            crop_box=(320, 0, 928, 1080),
        )

    line = output.getvalue().strip()
    assert line.startswith('TRACKING ')
    payload = json.loads(line.removeprefix('TRACKING '))
    assert payload['clip_index'] == 2
    assert payload['source_time'] == 11.0
    assert payload['faces'][0] == {
        'id': 7, 'x': 0.25, 'y': 0.1, 'width': 0.2,
        'height': 0.4, 'active': True,
    }
    assert payload['crop']['x'] == 0.16667
    assert payload['crop']['width'] == 0.31667


def test_backend_consumes_marker_without_adding_it_to_user_logs():
    app = pytest.importorskip('app')
    job_id = 'test-tracking-marker'
    app.jobs[job_id] = {'logs': []}
    marker = (
        'TRACKING {"clip_index":0,"frame":10,"source_time":3.5,'
        '"strategy":"TRACK","faces":[],"crop":null}\n'
    )
    try:
        app.enqueue_output(io.BytesIO(marker.encode('utf-8')), job_id)
        assert app.jobs[job_id]['tracking']['source_time'] == 3.5
        assert app.jobs[job_id]['tracking']['sequence'] == 1
        assert app.jobs[job_id]['tracking_timeline'] == [app.jobs[job_id]['tracking']]
        assert app.jobs[job_id]['logs'] == []
    finally:
        app.jobs.pop(job_id, None)


def test_preview_crop_advances_by_elapsed_video_frames():
    class FakeCameraman:
        def __init__(self):
            self.calls = []

        def get_crop_box(self, force_snap=False):
            self.calls.append(force_snap)
            return (len(self.calls), 0, 100, 100)

    cameraman = FakeCameraman()
    crop = advance_preview_crop(cameraman, frame_steps=3)

    assert cameraman.calls == [False, False, False]
    assert crop == (3, 0, 100, 100)


def test_preview_crop_only_snaps_on_first_elapsed_frame():
    class FakeCameraman:
        def __init__(self):
            self.calls = []

        def get_crop_box(self, force_snap=False):
            self.calls.append(force_snap)
            return (0, 0, 100, 100)

    cameraman = FakeCameraman()
    advance_preview_crop(cameraman, frame_steps=3, force_snap=True)

    assert cameraman.calls == [True, False, False]
