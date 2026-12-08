import os
import json
import shutil
import tempfile
import pytest
from hooks import watch_hook
from hooks import agent_hook


def test_problem_solution_selects_solution_in_mid_video():
    test_dir = tempfile.mkdtemp(prefix="test_watch_hook_ps_")
    try:
        # Create hypit_blueprint.json for Problem & Solution with duration 25
        blueprint = {
            "id": "problem-solution",
            "meta": {
                "title": "Problem & Solution UGC",
                "aspectRatio": "9:16",
                "duration": 25.0
            },
            "script": [
                {"text": "Masalah utama orang sering gagal adalah tidak fokus."},
                {"text": "Solusinya gunakan timer dan kontrol hal kecil."}
            ]
        }
        with open(os.path.join(test_dir, "hypit_blueprint.json"), "w", encoding="utf-8") as f:
            json.dump(blueprint, f)

        # Create transcript with intro problem at 0s-30s, and true solution at 120s-150s (minute 2)
        transcript = {
            "video_title": "Rahasia Produktivitas",
            "target_clips": 1,
            "segments": [
                {"start": 0.0, "end": 5.0, "text": "Kalo lu pernah bingung kenapa masalah hidup lu numpuk,"},
                {"start": 5.0, "end": 12.0, "text": "banyak orang ngerasa frustrasi dan stuck tiap hari."},
                {"start": 12.0, "end": 28.0, "text": "Rasanya capek banget dan gak tau harus mulai dari mana."},
                # Middle section
                {"start": 60.0, "end": 90.0, "text": "Gue udah riset puluhan buku dan studi kasus tentang fokus."},
                # Minute 2: Real Solution Transition
                {"start": 120.0, "end": 126.0, "text": "Nah solusinya adalah lu harus mulai kontrol hal kecil."},
                {"start": 126.0, "end": 135.0, "text": "Caranya pasang timer 25 menit dan breakdown tugas lu jadi aksi nyata."},
                {"start": 135.0, "end": 149.0, "text": "Tips ini terbukti bikin lu langsung fokus tanpa mikir panjang."},
                {"start": 149.0, "end": 180.0, "text": "Dengan metode ini, hasil kerja lu bakal naik berkali-kali lipat."}
            ]
        }
        with open(os.path.join(test_dir, "agent_transcript_ready.json"), "w", encoding="utf-8") as f:
            json.dump(transcript, f)

        # Run auto_curate_hypit_clip
        watch_hook.auto_curate_hypit_clip(test_dir)

        # Check injected clip in agent_clips_override.json
        override = agent_hook.check_agent_override(test_dir, wait_secs=0)
        assert override is not None
        shorts = override.get("shorts", [])
        assert len(shorts) == 1

        selected_clip = shorts[0]
        # Must select the solution segment around 120s, NOT the problem complaint at 0s!
        assert selected_clip["start"] >= 120.0, f"Expected start >= 120.0, got {selected_clip['start']}"
        # Duration must be compact (25-35s) because blueprint meta duration <= 35
        dur = selected_clip["end"] - selected_clip["start"]
        assert 25.0 <= dur <= 35.0, f"Expected compact duration between 25 and 35s, got {dur}"

        # Captions for TikTok and Instagram must be generated
        assert "video_description_for_tiktok" in selected_clip
        assert len(selected_clip["video_description_for_tiktok"]) > 10
        assert "video_description_for_instagram" in selected_clip
        assert len(selected_clip["video_description_for_instagram"]) > 10

        # Hook text & emoji
        assert len(selected_clip["viral_hook_text"]) > 0
        assert any(k in selected_clip["viral_hook_text"] for k in ["💡", "🚀", "🔥", "🧠", "✨", "Trik", "Fokus", "Rahasia"])
    finally:
        shutil.rmtree(test_dir, ignore_errors=True)


def test_blueprint_duration_compact_enforcement():
    test_dir = tempfile.mkdtemp(prefix="test_watch_hook_dur_")
    try:
        blueprint = {
            "meta": {
                "title": "Quick Tips",
                "duration": 30.0
            }
        }
        with open(os.path.join(test_dir, "hypit_blueprint.json"), "w", encoding="utf-8") as f:
            json.dump(blueprint, f)

        transcript = {
            "video_title": "Coding Tips",
            "segments": [
                {"start": 10.0, "end": 18.0, "text": "Kunci sukses tips coding adalah konsistensi."},
                {"start": 18.0, "end": 28.0, "text": "Fokus pada satu bahasa pemrograman dulu."},
                {"start": 28.0, "end": 40.0, "text": "Praktek tiap hari selama tiga puluh menit."},
                {"start": 40.0, "end": 55.0, "text": "Hasilnya bakal terasa dalam sebulan."}
            ]
        }
        with open(os.path.join(test_dir, "agent_transcript_ready.json"), "w", encoding="utf-8") as f:
            json.dump(transcript, f)

        watch_hook.auto_curate_hypit_clip(test_dir)

        override = agent_hook.check_agent_override(test_dir, wait_secs=0)
        assert override is not None
        clip = override["shorts"][0]
        dur = clip["end"] - clip["start"]
        assert 25.0 <= dur <= 35.0
    finally:
        shutil.rmtree(test_dir, ignore_errors=True)


def test_studio_custom_duration_respected_for_problem_solution():
    test_dir = tempfile.mkdtemp(prefix="test_watch_hook_custom_dur_")
    try:
        blueprint = {
            "id": "problem-solution",
            "meta": {
                "title": "Problem & Solution UGC",
                "aspectRatio": "9:16",
                "duration": 25.0
            }
        }
        with open(os.path.join(test_dir, "hypit_blueprint.json"), "w", encoding="utf-8") as f:
            json.dump(blueprint, f)

        # Studio specifies 60s - 90s in transcript metadata
        transcript = {
            "video_title": "Solusi Produktivitas Panjang",
            "target_clips": 1,
            "min_seconds": 60.0,
            "max_seconds": 90.0,
            "segments": [
                {"start": 0.0, "end": 15.0, "text": "Masalah fokus sering dihadapi para pekerja kreatif di kantor."},
                {"start": 15.0, "end": 35.0, "text": "Banyak yang merasa kewalahan dengan beban kerja harian."},
                {"start": 35.0, "end": 65.0, "text": "Solusinya adalah merancang sistem kerja yang jelas dan bertahap."},
                {"start": 65.0, "end": 95.0, "text": "Caranya fokus pada satu hal selama enam puluh menit penuh."}
            ]
        }
        with open(os.path.join(test_dir, "agent_transcript_ready.json"), "w", encoding="utf-8") as f:
            json.dump(transcript, f)

        watch_hook.auto_curate_hypit_clip(test_dir)

        override = agent_hook.check_agent_override(test_dir, wait_secs=0)
        assert override is not None
        clip = override["shorts"][0]
        dur = clip["end"] - clip["start"]
        # Must respect Studio custom duration (>= 60s), NOT overwritten to 25-35s!
        assert dur >= 60.0, f"Expected dur >= 60.0s, got {dur}s"
    finally:
        shutil.rmtree(test_dir, ignore_errors=True)


def test_auto_curate_target_clips_multiple_dynamic_parts():
    test_dir = tempfile.mkdtemp(prefix="test_watch_hook_multi_")
    try:
        transcript = {
            "video_title": "Tips Karir",
            "target_clips": 3,
            "min_seconds": 25.0,
            "max_seconds": 35.0,
            "segments": [
                {"start": 0.0, "end": 10.0, "text": "Tips pertama dalam karir adalah bangun komunikasi yang baik."},
                {"start": 10.0, "end": 30.0, "text": "Komunikasi yang jelas membuat rekan kerja mengerti tujuan kamu."},
                {"start": 40.0, "end": 50.0, "text": "Tips kedua adalah terus belajar skill baru setiap harinya."},
                {"start": 50.0, "end": 70.0, "text": "Skill baru akan membuka peluang karir yang lebih luas."},
                {"start": 80.0, "end": 90.0, "text": "Tips ketiga jangan takut mencoba tantangan baru di tempat kerja."},
                {"start": 90.0, "end": 110.0, "text": "Tantangan baru akan membuat mental dan kemampuan kita berkembang pesat."}
            ]
        }
        with open(os.path.join(test_dir, "agent_transcript_ready.json"), "w", encoding="utf-8") as f:
            json.dump(transcript, f)

        watch_hook.auto_curate_hypit_clip(test_dir)

        override = agent_hook.check_agent_override(test_dir, wait_secs=0)
        assert override is not None
        shorts = override.get("shorts", [])
        assert len(shorts) == 3, f"Expected 3 clips, got {len(shorts)}"

        # Check non-overlapping
        for i in range(len(shorts)):
            for j in range(i + 1, len(shorts)):
                s_i, e_i = shorts[i]["start"], shorts[i]["end"]
                s_j, e_j = shorts[j]["start"], shorts[j]["end"]
                assert max(s_i, s_j) >= min(e_i, e_j), f"Clip {i} [{s_i}, {e_i}] overlaps with Clip {j} [{s_j}, {e_j}]"

        # Check dynamic numbering in title
        for idx, clip in enumerate(shorts):
            assert f"Part {idx + 1}" in clip["title"], f"Expected 'Part {idx + 1}' in '{clip['title']}'"
    finally:
        shutil.rmtree(test_dir, ignore_errors=True)


def test_handle_transcript_hook_respects_agent_override():
    test_dir = tempfile.mkdtemp(prefix="test_watch_hook_agent_")
    try:
        # Pre-seed with agent curation
        agent_clips = [{"start": 5.0, "end": 35.0, "title": "Manual Agent Clip", "virality_score": 100}]
        agent_hook.submit_agent_clips(test_dir, agent_clips, source="local_agent_antigravity")

        transcript = {
            "video_title": "Test Title",
            "segments": [{"start": 0.0, "end": 40.0, "text": "Some transcript words."}]
        }
        with open(os.path.join(test_dir, "agent_transcript_ready.json"), "w", encoding="utf-8") as f:
            json.dump(transcript, f)

        # Trigger handle_transcript_hook
        watch_hook.handle_transcript_hook(test_dir, {"output_dir": test_dir})

        # Ensure original agent clip was preserved
        ov = agent_hook.check_agent_override(test_dir, wait_secs=0)
        assert ov is not None
        assert ov["source"] == "local_agent_antigravity"
        assert ov["shorts"][0]["title"] == "Manual Agent Clip"
    finally:
        shutil.rmtree(test_dir, ignore_errors=True)


def test_handle_transcript_hook_fallback_on_agent_inactive(monkeypatch):
    test_dir = tempfile.mkdtemp(prefix="test_watch_hook_fallback_")
    try:
        monkeypatch.setenv("AGENT_TIMEOUT_SECONDS", "1")
        transcript = {
            "video_title": "Solusi Sukses",
            "target_clips": 1,
            "min_seconds": 20.0,
            "max_seconds": 30.0,
            "segments": [
                {"start": 0.0, "end": 10.0, "text": "Masalah utama adalah sering menunda."},
                {"start": 10.0, "end": 30.0, "text": "Solusinya adalah mulai langkah pertama sekarang juga."}
            ]
        }
        with open(os.path.join(test_dir, "agent_transcript_ready.json"), "w", encoding="utf-8") as f:
            json.dump(transcript, f)

        # Trigger handle_transcript_hook with 1s timeout
        watch_hook.handle_transcript_hook(test_dir, {"output_dir": test_dir})

        # Verify fallback was triggered and generated override
        ov = agent_hook.check_agent_override(test_dir, wait_secs=0)
        assert ov is not None
        assert ov["source"] == "watcher_groq_fallback"
        assert len(ov["shorts"]) == 1
    finally:
        shutil.rmtree(test_dir, ignore_errors=True)

