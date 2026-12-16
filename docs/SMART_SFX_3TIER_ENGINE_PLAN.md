# Smart SFX 3-Tier Engine — Integration Plan (`real-sfx` + Openverse CC0 + `earshot`)

> **Status:** Planned (Siap Eksekusi)  
> **Scope:** `backend/services/sfx_engine.py`, `backend/services/explainer_runner.py`, `backend/hooks/agent_hook.py`, `backend/main.py` (atau post-audio mix), `ShortsCraft_Colab_A100.ipynb`, `backend/tests/test_sfx_engine.py`  
> **Prinsip Utama:** **Biaya \$0, Fail-Open, Anti-Doubling, Terisolasi** — menggabungkan rekaman foley asli (lokal + Openverse CC0) dengan fallback prosedural CPU-only (`earshot`) untuk `bang-motion` Clip Generator dan **Explainer Studio**.

---

## 1. Arsitektur 3-Tier SFX Waterfall

Saat sebuah scene atau cue ilustrasi meminta sound effect (mis. `paper_fold`, `clay_pop`, `ink_scratch`, `whoosh`, `gavel_hit`, `coin_drop`), `sfx_engine.py` mengeksekusi 3 lapisan secara berurutan dan berhenti di lapisan pertama yang sukses:

| Prioritas | Tier | Sumber | Cara Kerja | Karakteristik |
|---|---|---|---|---|
| **1** | **Tier 1 — Local Real Foley** | Pola `Clipwing/real-sfx` (`SFX_LIBRARY_DIR` lokal / Google Drive) | Mencocokkan tag/nama file `.wav`/`.mp3`/`.ogg` di folder library milik user (`config.json` opsional) + validasi durasi & loudness. | Rekaman asli kualitas terbaik, 100% offline, 0ms latency. |
| **2** | **Tier 2 — Online Real CC0** | `WordPress/openverse` Public Audio API (`/v1/audio/`) | Query `GET https://api.openverse.org/v1/audio/?q=<kw>&category=sound_effect&license=cc0&page_size=8` (tanpa API key), pilih durasi ≤ `4.0s`, unduh & konversi ke `48kHz stereo WAV`, simpan di **SHA-256 disk cache**. | Rekaman foley nyata & legal (CC0); pemakaian ke-2 otomatis hit cache lokal (offline). |
| **3** | **Tier 3 — Offline Code Synth** | `Leonxlnx/earshot` (922 desain suara, CPU-only) | Menjalankan `earshot make "<prompt>" -o <cache_path>` di CPU, konversi ke `48kHz stereo WAV`, simpan di cache. | 100% offline, tanpa GPU, tanpa model AI berat — **dijamin tidak pernah gagal dapat SFX**. |

---

## 2. Modul Inti: `backend/services/sfx_engine.py`

### A. Katalog Intent SFX Kanonik & Pemetaan Style
Setiap intent dipetakan ke kata kunci yang optimal untuk Tier 1 (file tag), Tier 2 (Openverse query), dan Tier 3 (`earshot` prompt):

| Intent ID | Default untuk Style / Momen | Query Openverse (Tier 2) | Prompt `earshot` (Tier 3) |
|---|---|---|---|
| `whoosh` | Transisi scene Explainer / cutaway umum | `soft whoosh transition` | `soft clean whoosh transition` |
| `paper_fold` | `bang-motion` style `origami` / `vox-halftone` | `paper fold crisp` | `crisp paper fold` |
| `clay_pop` | `bang-motion` style `clay_motion` | `soft pop bubble` | `soft playful pop` |
| `ink_scratch` | `bang-motion` style `ink_motion` | `pen writing paper` | `pen stroke on paper` |
| `coin_drop` | Topik uang / tabungan / investasi | `coin clink metal` | `single coin drop` |
| `stamp_hit` | Stempel / peringatan / badge penting | `rubber stamp thud` | `crisp stamp thud` |
| `gavel_hit` | Hukum / aturan / putusan | `wooden gavel hit` | `wooden gavel knock` |
| `shield_block` | Proteksi / asuransi / keamanan | `soft metallic thud` | `clean impact block` |
| `gear_spin` | Sistem / flywheel / proses | `mechanical click gear` | `soft mechanical click` |
| `ui_click` | Kartu / checklist / terminal | `clean interface click` | `subtle ui click` |

### B. Kontrak Fungsi Utama (`backend/services/sfx_engine.py`)
1. `resolve_sfx(intent: str, *, max_duration: float = 2.5) -> Optional[Dict[str, Any]]`
   - Cek cache disk terlebih dulu (`SFX_CACHE_DIR/<sha256(intent)>.wav`).
   - Jika cache miss: jalankan **Tier 1** → **Tier 2 (Openverse CC0)** → **Tier 3 (`earshot`)**.
   - Setiap file yang lolos dinormalisasi ke `48kHz stereo WAV` dengan trim silence awal/akhir (`silenceremove`) + fade-in/out `5ms` agar bebas bunyi *click/pop*.
   - Kembalikan `{ path, tier, intent, duration_sec, attribution? }`.
2. `build_sfx_track(events: List[Dict[str, Any]], total_duration: float, out_wav: str) -> Dict[str, Any]`
   - Menerima daftar event `[{"t": 12.4, "sfx": "ink_scratch", "gain_db": -18.0}, ...]`.
   - **Aturan Anti-Doubling (dari `real-sfx`):**
     - Deduplikasi event yang berjarak `< 0.25s` agar suara tidak bertumpuk ganda.
     - Menghasilkan track terpisah `sfx_track.wav` (durasi tepat `total_duration`, 48kHz stereo) menggunakan FFmpeg `adelay` + `volume` + `amix=inputs=N:normalize=0:dropout_transition=0` + `alimiter`.
   - Menulis laporan terukur `sfx_report.json` (`events_requested`, `events_placed`, `tiers_used`, `dropped_duplicates`, `lufs_target`).
3. `mix_sfx_into_video(video_path: str, events: List[Dict[str, Any]], output_path: str) -> bool`
   - Menggabungkan `sfx_track.wav` ke audio video eksisting (pembicara/VO tetap `0 dB`, SFX di `-18 dB` default / `SFX_GAIN_DB`), `-c:v copy` (tanpa re-encode video — selesai < 1 detik!).
   - **Fail-Open:** Jika `ENABLE_SMART_SFX != "1"` atau tidak ada SFX yang berhasil di-resolve, kembalikan `False` dan biarkan video asli utuh tanpa error.

---

## 3. Titik Integrasi (Dual Pipeline — Zero Risk)

### A. Integrasi ke `bang-motion` Clip Generator
1. **`backend/hooks/agent_hook.py`:**
   - Tambahkan field opsional `"sfx"` (string max 40 char) pada schema `sanitize_motion_cues()`.
   - Jika cue `custom_html` tidak menyertakan `"sfx"`, otomatis isi default berdasarkan `style`:
     - `clay_motion` → `"clay_pop"`
     - `ink_motion` → `"ink_scratch"`
     - `origami` → `"paper_fold"`
2. **Audio Mix Pass (setelah Remotion + motion overlay selesai di `backend/main.py`):**
   - Jika `ENABLE_SMART_SFX=1` dan klip memiliki `motion_cues`:
     - Bangun `events = [{"t": max(0.0, cue["start_offset"] - 0.08), "sfx": cue.get("sfx") or "whoosh"} for cue in motion_cues]`.
     - Jalankan `sfx_engine.mix_sfx_into_video(...)` dengan `-c:v copy` (super cepat, < 1 detik per klip, tidak menyentuh kualitas video).

### B. Integrasi ke `Explainer Studio`
1. **`backend/services/explainer_runner.py`:**
   - Pada tahap Audio Mixing (`run_explainer_job()`):
     - Jika `ENABLE_SMART_SFX=1`: bangun `sfx_track.wav` lewat `sfx_engine.build_sfx_track(events, duration, sfx_wav)` untuk setiap pergantian scene.
     - **Anti-Doubling:** Panggil `mix_master.py` dengan `--events-json "[]"` (mematikan `whoosh` sintetis bawaan `mix_master.py` agar tidak dobel!), lalu gabungkan `sfx_track.wav` bersih ke `mix.wav` bersama `voice.wav` dan BGM.
     - Simpan juga `sfx_track.wav` & `sfx_report.json` di folder `explainer_<job_id>/` agar bisa diaudit kapan saja.

---

## 4. Konfigurasi Environment & Colab (`ShortsCraft_Colab_A100.ipynb`)

| Env Var | Default | Fungsi |
|---|---|---|
| `ENABLE_SMART_SFX` | `1` (Colab) / `0` (lokal opsional) | Master toggle 3-Tier SFX Engine (fail-open jika `0`). |
| `SFX_LIBRARY_DIR` | `/content/drive/MyDrive/ShortsCraft_SFX` | Folder Tier 1 (library rekaman asli milik user). |
| `SFX_CACHE_DIR` | `/content/drive/MyDrive/ShortsCraft_SFX_Cache` | Cache permanen lintas sesi Colab untuk hasil Tier 2 (Openverse) & Tier 3 (`earshot`). |
| `SFX_GAIN_DB` | `-18` | Level volume SFX relatif terhadap suara pembicara/VO. |
| `OPENVERSE_SFX_ENABLED` | `1` | Aktif/nonaktifkan pencarian online Tier 2 Openverse CC0. |

**Update Cell 5 Colab (Opsional & Non-Blocking):**
```bash
uv pip install --python /content/shortscraft-venv/bin/python "earshot @ git+https://github.com/Leonxlnx/earshot" || echo "earshot install skipped"
```

---

## 5. Rencana Validasi Ringan (Lokal)

1. **Unit Tests (`backend/tests/test_sfx_engine.py`):**
   - **Waterfall Priority Test:** Tier 1 menang jika file ada → jatuh ke Tier 2 (mock Openverse JSON) jika Tier 1 kosong → jatuh ke Tier 3 (mock `earshot`) jika Tier 2 offline/gagal.
   - **Openverse CC0 & Cache Test:** Query pertama memanggil endpoint `license=cc0` & menulis cache; query kedua langsung hit cache dengan `0` panggilan HTTP.
   - **Anti-Doubling Test:** Dua event berjarak `< 0.25s` dideduplikasi menjadi 1 event di `sfx_report.json`.
   - **Style Default Mapping Test:** `sanitize_motion_cues()` mengisi default `sfx` sesuai style (`clay_motion` → `clay_pop`, `ink_motion` → `ink_scratch`, `origami` → `paper_fold`).
   - **Fail-Open Test:** Saat `ENABLE_SMART_SFX=0` atau semua tier gagal, fungsi mengembalikan `False`/`None` tanpa melempar exception.
2. **Regresi Suite Existing:**
   - `python -m pytest backend/tests/test_sfx_engine.py backend/tests/test_explainer_router.py backend/tests/test_motion_cues.py backend/tests/test_caption_cutaway_hide.py -v` → seluruh test lama (97) + test baru harus **100% pass**.
