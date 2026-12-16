# Explainer Studio V3 — Antigravity Agent Hook (`watch_hook.py --agent`) Integration Plan

> **Status:** Planned (Siap Eksekusi)  
> **Scope:** `backend/routers/explainer.py`, `backend/services/explainer_runner.py`, `backend/hooks/watch_hook.py`, `backend/tests/test_explainer_router.py`, `ShortsCraft_Colab_A100.ipynb`  
> **Prinsip:** Memakai ulang bridge HTTPS + `X-Agent-Hook-Token` + daemon `watch_hook.py --agent` yang sudah berjalan untuk Clip Generator (0 daemon baru, 0 tunnel baru, fallback otomatis ke Groq jika watcher tidak aktif).

---

## 1. Alur Kerja Mode 2 (Agent-First + Fallback Groq)

| Tahap | Aktor | Mekanisme |
|---|---|---|
| **1. Trigger Job** | User di UI `Explainer Studio` | Klik **render explainer video** (`POST /api/explainer/generate`). |
| **2. Emit Hook** | `explainer_runner.py` | Menyelesaikan `repo-ingest` (jika ada `source_url`), lalu menulis `explainer_agent_ready.json` di `OUTPUT_DIR/explainer_<job_id>/` dan mencatat pointer `OUTPUT_DIR/latest_explainer_hook.json`. |
| **3. Dual-Poll & Claim** | `watch_hook.py --agent` | Loop yang sama memantau `/api/agent-hook/latest` (Clip Generator) **dan** `/api/explainer/agent-hook/latest` (Explainer Studio). Saat ada job baru belum di-claim, watcher memanggil `POST /api/explainer/agent-hook/claim/{job_id}` (TTL `300s`), menyalin JSON ke `backend/output/explainer_<job_id>/explainer_agent_ready.json`, lalu membangunkan Antigravity. |
| **4. Kurasi & Submit** | Antigravity Agent | Membaca `topic`, `style_id`, `style_meta`, `reference` (`repo-ingest`), lalu mengirim `{ title, scenes, custom_scene_html? }` lewat `POST /api/explainer/agent-hook/submit/{job_id}`. |
| **5. Render / Fallback** | `explainer_runner.py` | Jika `explainer_agent_override.json` masuk sebelum timeout, pakai `title` + `scenes` (dan `custom_scene_html` bila disertakan; jika tidak, injeksi ke `styles/<style_id>/demo/index.html`). Jika timeout / watcher mati (`EXPLAINER_AGENT_WAIT_SECONDS=0`), otomatis fallback ke Groq `_llm_scenes()`. |

---

## 2. Perubahan per Modul

### Bagian A — Hook Endpoints di `backend/routers/explainer.py`

Reuse `_verify_hook_token` dari `routers.agent_hook` agar seluruh endpoint hook terlindungi `X-Agent-Hook-Token` yang sama.

| Method & Path | Fungsi | Payload / Response |
|---|---|---|
| `GET /api/explainer/agent-hook/latest` | Mengembalikan job Explainer terbaru yang sedang menunggu Agent | `{ job_id, topic, style_id, style_meta, aspect, duration_sec, language, source_url, reference, timestamp, claimed, override_exists }` (`404` jika tidak ada) |
| `POST /api/explainer/agent-hook/claim/{job_id}` | Memasang `explainer_review.lock` (`TTL` default `300s`, range `30–900s`) | `{ ok: true, job_id, claimed_by, ttl_seconds, already_overridden }` |
| `POST /api/explainer/agent-hook/release/{job_id}` | Melepas `explainer_review.lock` | `{ ok: true, job_id, released }` |
| `POST /api/explainer/agent-hook/submit/{job_id}` | Menerima hasil kurasi Agent, menulis `explainer_agent_override.json`, dan melepas lock | Body: `{ title, scenes: [{heading, text, voiceover}], custom_scene_html?: str, source?: str }` → `{ ok: true, job_id, scene_count, has_custom_html }` |

Validasi wajib pada `/submit/{job_id}`:
- `_JOB_ID_RE.match(job_id)` + pastikan direktori `explainer_<job_id>` berada di dalam `OUTPUT_DIR` (anti path-traversal).
- Minimal 1 scene valid (`heading` / `text` / `voiceover` non-kosong), maks 8 scene.
- Jika `custom_scene_html` diisi: batas ukuran maks `256 KB` dan wajib memuat kontrak `window.seekTo` + `window.READY` (jika tidak, abaikan `custom_scene_html` dengan warning dan fallback ke `build_injected_scene_html()`).

---

### Bagian B — Wait-for-Agent & Override di `backend/services/explainer_runner.py`

1. **Helper File Hook (di `explainer_runner.py`):**
   - `emit_explainer_hook(job_id, out_dir, payload)` → tulis `explainer_agent_ready.json` + `OUTPUT_DIR/latest_explainer_hook.json`.
   - `is_explainer_review_active(out_dir)` → cek `explainer_review.lock` belum expired.
   - `claim_explainer_review(out_dir, claimed_by, ttl_seconds)` / `release_explainer_review(out_dir)`.
   - `save_explainer_override(out_dir, title, scenes, custom_scene_html=None, source="local_agent_antigravity")`.
   - `wait_for_explainer_override(job_id, out_dir, wait_secs)` → polling setiap `1.5s` (async-safe via `asyncio.sleep`) sambil mengecek `_check_cancel(job_id)`; jika lock aktif, perpanjang tunggu hingga lock selesai/expired (maks `300s`).
2. **Integrasi di `run_explainer_job()`:**
   - Jika `params.get("script_scenes")` **sudah diisi** oleh user dari tombol *Draft Script* UI, langsung pakai `script_scenes` (skip wait hook).
   - Jika belum ada `script_scenes` dan `EXPLAINER_AGENT_WAIT_SECONDS > 0` (default `90` detik):
     - Resolve `source_url` via `repo-ingest.mjs` dulu agar Agent menerima konteks lengkap.
     - Emit hook (`explainer_agent_ready.json`) & log: `📡 [EXPLAINER HOOK] Waiting up to {wait}s for Antigravity Agent (fallback: Groq)...`.
     - Panggil `await wait_for_explainer_override(...)`.
     - Jika override diterima: pakai `override["title"]`, `override["scenes"]`, dan simpan `override.get("custom_scene_html")` untuk tahap build `scene.html`.
     - Jika timeout: log `⏱️ [EXPLAINER HOOK] No agent override; falling back to Groq scriptwriter.` lalu panggil `generate_script(...)` (Groq).
3. **Penggunaan `custom_scene_html` (Opsional):**
   - Jika override membawa `custom_scene_html` valid (Three.js/Canvas buatan Antigravity sendiri), tulis langsung sebagai `scene.html` (dengan injeksi timing `captions.json` jika belum ada); jika tidak, jalankan `build_injected_scene_html()` seperti V2.

---

### Bagian C — Dual-Poll di `backend/hooks/watch_hook.py`

1. **Tanpa Terminal Tambahan:**
   - Di loop `watch_hook.py --agent`, selain memanggil `get_latest_hook_info()` (Clip Generator), tambahkan pengecekan ringan `get_latest_explainer_hook_info()` (baik mode `colab` via `GET /api/explainer/agent-hook/latest` maupun mode `local` via `OUTPUT_DIR/latest_explainer_hook.json`).
   - Lewati jika `override_exists == True` atau `claimed == True` atau `timestamp <= watch_start_ts`.
2. **Auto-Claim & Local Mirror:**
   - Ketika job Explainer baru terdeteksi:
     - Panggil `POST /api/explainer/agent-hook/claim/{job_id}` (TTL `300s`).
     - Simpan mirror lokal ke `D:\Project\Project Shortscraft\backend\output\explainer_<job_id>\explainer_agent_ready.json`.
     - Cetak banner terstruktur:
       ```text
       📡 [WATCHER -> ANTIGRAVITY AGENT] New COLAB Explainer job ready for review!
          Job ID       : <job_id>
          Style        : <style_id> (<aspect>, <duration_sec>s, <language>)
          Topic        : <topic>
          Local Mirror : ...\backend\output\explainer_<job_id>\explainer_agent_ready.json
       ```
     - Exit `0` (one-shot) sehingga Antigravity langsung terbangun, menyusun script/scene, submit via helper `submit_explainer_override()`, dan auto-rearm `watch_hook.py --agent`.

---

### Bagian D — Update Colab Notebook (`ShortsCraft_Colab_A100.ipynb`)

- Di **Cell 7** (`be_env` backend `:8001`), tambahkan:
  - `"EXPLAINER_AGENT_WAIT_SECONDS": "120"` (selaras dengan `AGENT_WAIT_SECONDS: "120"` milik Clip Generator).

---

## 3. Rencana Validasi Ringan (Lokal)

1. **Backend `pytest`** (`python -m pytest backend/tests/test_explainer_router.py backend/tests/test_motion_cues.py backend/tests/test_caption_cutaway_hide.py -v`):
   - Test `GET /api/explainer/agent-hook/latest` mengembalikan `404` saat kosong dan `200` setelah `emit_explainer_hook()`.
   - Test `POST /api/explainer/agent-hook/claim/{job_id}` mengaktifkan lock dan `submit/{job_id}` menulis `explainer_agent_override.json` + melepas lock.
   - Test `wait_for_explainer_override()` langsung mengembalikan override saat file tersedia dan fallback `None` saat timeout (`wait_secs=0`).
   - Test `watch_hook.py` helper mendeteksi job Explainer lokal baru dan mengabaikan yang sudah `override_exists`.
2. **Manual E2E di Colab (setelah push):**
   - Pull & restart `:8001` di Colab, klik **render explainer video** di UI `Explainer Studio` → pastikan `watch_hook.py --agent` otomatis menangkap job, Antigravity submit script/scene, dan Colab menyelesaikan render MP4 3D/Canvas.
