import os
import json
import shutil
import tempfile
import pytest
import watch_hook
import agent_hook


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
        assert "💡" in selected_clip["viral_hook_text"]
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
