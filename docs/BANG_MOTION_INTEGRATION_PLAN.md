# Rencana Integrasi `bang-motion` ke Pipeline ShortsCraft (Phase 3 AI Analysis → Phase 5 Render)

> **Status:** Tahap 1 (Instalasi Skill `.agents/skills/bang-motion/`) **SELESAI** · Tahap 2 (Render Service + Backend) **SELESAI** · Tahap 3 (Toggle Frontend) **SELESAI** · Tahap 4 (Custom HTML Cue) **Belum**  
> **Status Validasi:** Unit test hijau (`render-service`: 11 test, `backend`: 9 test). **E2E render klip nyata ditunda ke Google Colab** (butuh GPU + stack Docker penuh).  
> **Target Utama:** Menghasilkan sisipan *motion graphics* sinematik `9:16` (3–5 detik, deterministik GSAP) yang direncanakan otomatis saat **Phase 3 (AI Analysis)** berdasarkan timestamp transkrip, lalu dirender & digabung dalam 1 pass di **Phase 5 (`render-service :3100`)**.

---

## 1. Latar Belakang & Prinsip Desain

Video klip podcast vertikal (`9:16`) sering kehilangan retensi di detik ke-10 sampai ke-45 karena visual hanya menampilkan wajah pembicara statis.  
Dengan menggabungkan **AI Analysis (Phase 3)** dan **aturan `bang-motion` v1.19.0**:

1. **Sinkron 100% dengan ucapan:** AI membaca `transcript.json` per kalimat/kata dan menentukan detik tepat munculnya grafik/teks (misalnya saat pembicara menyebut *"-8% vs -40%"* atau *"3 Syarat Entry"*).
2. **Bukan slide PPT (*Anti-Slide Rules*):** Setiap cue memakai kamera/dunia bergerak (whip, push-through, bar spring, marker sweep) dengan timeline GSAP deterministik — bukan fade-in/fade-out teks biasa.
3. **Cepat & hemat compute:** Hanya merender 1–2 momen klimaks berdurasi **3–5 detik** (~90–150 frame) per klip, bukan 80 detik penuh → tambahan waktu render hanya **~5–10 detik/klip**.
4. **100% Backward-Compatible & Fail-Safe:** Jika `MOTION_GRAPHICS=0`, `motion_cues` kosong, atau render cue gagal, pipeline tetap menyelesaikan klip dengan subtitle Remotion tanpa error.

---

## 2. Arsitektur End-to-End & Pemetaan Port/Endpoint

| Tahap | Service / Port | Input | Proses Utama | Output |
|---|---|---|---|---|
| **Phase 2: Transcribing** | Backend (`:8001`) | Video sumber | Groq Whisper / Faster-Whisper | `transcript.json` (word & segment timestamps) |
| **Phase 3: AI Analysis** | Antigravity Mode 2 (`watch_hook.py --agent`) / Groq Mode 1 | `transcript.json` | Memilih `N` klip + menyusun `motion_cues[]` (maks 2 cue/klip, 3–5 detik, tepat di timestamp angka/poin/punchline) | `agent_clips_override.json` → `POST /api/agent-hook/submit/{job_id}` → `clips_plan.json` |
| **Phase 4: Worker Clips** | Backend (`:8001`) | `clips_plan.json` + video sumber | TransNetV2 + MediaPipe/YOLO + Reframe v2 (`1080×1920`) | `raw_clip_1..N.mp4` |
| **Phase 5A: Render Subtitle Overlay** | Render Service (`:3100`) | `subtitles`, `hook` | Remotion `renderFrames()` (`overlayOnly: true`) | `/tmp/remotion-frames-<idx>/element-%04d.png` |
| **Phase 5B: Render Bang-Motion Cues** | Render Service (`:3100`) | `motionCues[]` | Template HTML+GSAP (`?clean=1`) → Headless Chromium `window.OPENER.seek(t)` per frame | `/tmp/bm-cue-<idx>-<c>/f%05d.png` |
| **Phase 5C: 1-Pass FFmpeg Composite** | Render Service (`:3100`) | `raw_clip_N.mp4` + subtitle PNG + motion cue PNGs | Filtergraph overlay bersyarat `enable='between(t,start,end)'` + encode `h264_nvenc` / `libx264` + `-c:a copy` + `-movflags +faststart` | `remotion_<idx>_<ts>.mp4` |

```text
[Phase 3: AI Analysis]
  agent_clips_override.json  ──(HTTPS POST /api/agent-hook/submit/{job_id})──▶  [Backend :8001]
  { start, end, title, viral_hook_text, motion_cues: [...] }                         │
                                                                                     ▼
                                                                       POST /render (payload + motionCues)
                                                                                     │
                                                                                     ▼
                                                                       [Render Service :3100]
                                                                       ├── Remotion renderFrames() -> Subtitle PNG
                                                                       ├── Bang-Motion Chromium   -> Cue PNGs (3-5s)
                                                                       └── FFmpeg 1-Pass Composite -> Final MP4
```

---

## 3. Kontrak Data `motion_cues` (JSON Schema)

Setiap item klip di `agent_clips_override.json` dan `clips_plan.json` menerima field opsional `motion_cues`:

```json
{
  "start": 215.5,
  "end": 296.0,
  "title": "Minus 8% vs Minus 40% IHSG: Dilema Patriotik Danantara",
  "viral_hook_text": "PILIH PATRIOTIK TAPI MINUS 40% ATAU MINUS 8%?",
  "motion_cues": [
    {
      "id": "cue_1",
      "template": "stat_compare",
      "mode": "cutaway",
      "start_offset": 8.4,
      "duration": 4.0,
      "theme": "editorial_dark",
      "data": {
        "kicker": "PORTFOLIO RETURN 2026",
        "left_label": "DIM GLOBAL",
        "left_value": "-8%",
        "left_tone": "positive",
        "right_label": "FULL IHSG",
        "right_value": "-40%",
        "right_tone": "danger",
        "footnote": "Data Rapat DPR · 31 Okt 2026"
      }
    },
    {
      "id": "cue_2",
      "template": "checklist_steps",
      "mode": "overlay_card",
      "start_offset": 38.0,
      "duration": 4.2,
      "theme": "editorial_dark",
      "data": {
        "heading": "3 SYARAT MASUK LAGI",
        "items": [
          "Rupiah menguat ke 17.700",
          "Tensi politik mereda",
          "Interim update MSCI positif"
        ]
      }
    }
  ]
}
```

### Aturan Validasi Ketat (Guardrails)
- **Maksimum cue per klip:** `2` cue (mencegah video terasa penuh dan menjaga render tetap < 10 detik).
- **Durasi per cue:** `2.5s – 5.5s` (di-clamp otomatis).
- **Anti-tabrakan dengan Auto-Hook:** `start_offset >= 3.5` detik (agar tidak menimpa hook judul di 0–3 detik pertama) dan `start_offset + duration <= clip_duration - 1.5`.
- **Anti-overlap antar-cue:** jarak minimal `3.0` detik antar cue.
- **Mode tampilan (`mode`):**
  - `cutaway`: layar penuh `1080×1920` (dengan transisi whip/push masuk-keluar, audio narasumber tetap berjalan).
  - `overlay_card`: latar transparan (`omitBackground: true`), kartu/grafik melayang di zona aman atas-tengah (`y: 18%–62%`) sehingga wajah pembicara dan subtitle di bawah (`y: 68%–84%`) tetap terbaca jelas.

---

## 4. Katalog 4 Template GSAP `bang-motion` (Tahap 2)

Seluruh template wajib mematuhi hukum `bang-motion` v1.19.0:
- Expose `window.OPENER = { ready: true, DURATION, tl, seek(t) }`.
- Mendukung `?clean=1` (tahan di frame 0 untuk export deterministik) dan `?debug=1` (scrubber review).
- Tidak ada font klise generik (pakai `Syne` / `Space Grotesk` / `Instrument Serif` + `JetBrains Mono`).
- Maksimal 2 tingkat teks per adegan, gerak datang dari kamera/bar/marker/spring — bukan sekadar `opacity: 0 → 1`.

| Template ID | Kapan AI Memilihnya | Elemen Visual & Bahasa Gerak | Mode Default |
|---|---|---|---|
| `stat_compare` | Pembicara membandingkan 2 angka/fakta (*-8% vs -40%*, *10 jt vs 100 jt*) | 2 kolom bar spring vertikal + counter roll + stempel selisih | `cutaway` |
| `checklist_steps` | Pembicara menyebut 2–4 syarat/langkah/alasan (*3 Syarat Entry*, *3 Ancaman*) | Kartu editorial dengan baris masuk stagger + centang SVG draw-in | `overlay_card` |
| `kinetic_punch` | Kalimat klimaks / analogi tajam (*Boss Level 99*, *Telur Goreng*) | Tipografi display 3D-tilt + sorotan marker sweep + getar kamera mikro | `cutaway` |
| `quote_callout` | Kutipan penting / angka tunggal (*163 Tahun*, *Bounty $11,6 Miliar*) | Angka raksasa counter-up + 1 baris konteks + aksen garis progres | `overlay_card` |

---

## 5. Peta Penambahan & Perubahan Kode (Per File)

> Status di bawah mencerminkan implementasi aktual (Tahap 2–3 **SELESAI**).

### A. `render-service/` (Node.js / TypeScript — Port `:3100`)

1. **`render-service/src/motion-templates.ts` *(BARU — selesai)***
   - Generator HTML+CSS+GSAP untuk 4 template (`stat_compare`, `checklist_steps`, `kinetic_punch`, `quote_callout`) dengan stage terkunci `1080×1920`.
   - `escapeHtml()` dipakai untuk seluruh string input (anti-XSS/injection).
   - GSAP **di-bundle lokal** (`node_modules/gsap/dist/gsap.min.js`), bukan CDN, agar render di Colab/Docker tidak bergantung jaringan.
   - Font di-embed sebagai data URI dari `render-service/assets/fonts/*.woff2` (Syne 800, Space Grotesk 500/700, Instrument Serif 400, JetBrains Mono 500) → render deterministik tanpa unduhan saat runtime.
   - `sanitizeMotionCues()` jadi satu-satunya gerbang validasi cue (dipakai server **dan** worker).

2. **`render-service/src/motion-renderer.ts` *(BARU — selesai)***
   - Satu instance Headless Chromium (`puppeteer-core`). Resolusi binary berurutan: `PUPPETEER_EXECUTABLE_PATH` / `CHROME_PATH` → `ensureBrowser({ chromeMode: "headless-shell" })` (browser milik Remotion, unduh otomatis bila belum ada) → fallback path cache `node_modules/.remotion/chrome-headless-shell/<platform>/...`.
     - Catatan: `ensureBrowser()` di Remotion 4.0.523 memperlakukan `browserExecutable` sebagai **path absolut**; mengoper string seperti `"chrome-headless-shell"` membuat fungsi itu melempar error "path doesn't exist". Karena itu `browserExecutable` sengaja dibiarkan kosong dan mode-nya disetel lewat `chromeMode`.
   - Untuk tiap cue: `page.setContent(html)` → tunggu `window.OPENER.ready` + `document.fonts.ready` → loop deterministik `OPENER.seek(i/fps)` → **tunggu 2× `requestAnimationFrame`** (agar screenshot menangkap paint terbaru, kontrak `export-frames.mjs`) → `page.screenshot({ omitBackground: cue.mode === 'overlay_card' })`.
   - Frame ditulis ke `/tmp/bm-cue-<id>-*/f%05d.png`. Bila satu cue gagal, seluruh folder cue yang sudah terlanjur dibuat pada batch tersebut **dihapus** sebelum error dilempar (tidak ada leak `/tmp`).

3. **`render-service/src/motion-ffmpeg.ts` *(BARU — selesai)***
   - `buildOverlayFiltergraph(cues)` → filtergraph 1-pass, cue berada di **bawah** layer subtitle.
   - `buildCueInputArgs(cue)` → input FFmpeg `-itsoffset <start> -framerate <fps> -i <pattern>`.

4. **`render-service/src/render-worker.ts` & `render-service/src/server.ts` *(EDIT — selesai)***
   - `RenderParams.props.motionCues?: MotionCue[]` + schema Zod `motionCueSchema`.
   - `compositePngOverlayWithFfmpeg()` menerima `cueOverlays`; urutan layer: `[0:v]` base → `[2..k:v]` cue → `[1:v]` subtitle (teratas).
   - Kegagalan render cue tidak menggagalkan render: cue dilewati, klip tetap selesai.

5. **`render-service/package.json` + `Dockerfile` *(EDIT — selesai)***
   - Dependency baru: `gsap`, `puppeteer-core` (tidak mengunduh browser).
   - `Dockerfile` menyalin `render-service/assets/` agar font woff2 tersedia di image.

### B. `backend/` (Python / FastAPI — Port `:8001`)

6. **`backend/hooks/agent_hook.py` *(EDIT — selesai)***
   - `sanitize_motion_cues()` (Python): maks 2 cue, durasi 2.5–5.5s, `start_offset >= 3.5`, jarak antar cue ≥ 3.0s, tail guard 1.5s, whitelist template/mode, batas panjang teks.
   - `submit_agent_clips()` menyimpan `motion_cues` yang sudah disanitasi; nilai mentah dibuang.

7. **`backend/pipeline/dynamic_captions.py` & `backend/engine/subtitles.py` & `backend/main.py` *(EDIT — selesai)***
   - Helper `_apply_motion_cues(payload, motion_cues)` menjadi satu-satunya gerbang cue: cue hanya masuk payload bila `MOTION_GRAPHICS != 0`.
   - `motion_cues` diteruskan ke **semua** renderer Remotion, bukan hanya `multi_style`: `render_multi_style`, `render_cinematic`, `render_beveled_cutout`, `render_slime_drip`, `render_neon_scribble` — dan dari `subtitles.py` ke semua branch preset (`multi_style`, `cinematic_split`, `beveled_cutout`, `slime_drip`, `neon_scribble`).
   - `generate_ass(..., motion_cues=None)` → semua fungsi `render_*`.
   - `auto_caption_clip(..., motion_cues=None)` meneruskan `clip.get('motion_cues')` dari metadata klip.

8. **`backend/routers/jobs.py` *(EDIT — selesai)***
   - Field baru `motion_graphics` (form `/api/process` dan body rerun) → env job `MOTION_GRAPHICS=1|0`.
   - `_extract_job_settings()` mennalekan `motion_graphics` agar bubble rerun mencerminkan setup asli.

### C. `frontend/` (React / Vite — Tahap 3, English UI Only)

9. **`frontend/src/components/studio/ClipGeneratorStudio.jsx` *(EDIT — selesai)***
   - Toggle **Motion Graphics** (English UI) di Studio, ikut tersimpan di draft (localStorage) dan dikirim saat submit.

10. **`frontend/src/components/studio/StudioClip.jsx` *(EDIT — selesai)***
    - Toggle **Motion Graphics** di bubble rerun Phase 5 (`Remotion Subs`), meneruskan flag `motion_graphics` ke backend saat re-run.

11. **`frontend/src/App.jsx` *(EDIT — selesai)***
    - Kirim `motion_graphics: '1' | '0'` saat submit job dan menerima override `motion_graphics` dari rerun.

---

## 6. Estimasi Performa & Resource (Colab A100 / L4 / T4)

| Metrik | Nilai Estimasi | Keterangan |
|---|---|---|
| Frame per cue (4 detik @ 30 fps) | `120 frame` | Hanya potongan 3–5 detik, bukan 80 detik penuh |
| Waktu render 1 cue (A100 / L4) | `~3–5 detik` | 2 cue/klip ≈ **+6–10 detik/klip** |
| Disk sementara `/tmp` per cue | `~40–80 MB` | Langsung dihapus di `finally` setelah FFmpeg composite selesai |
| Tambahan pass encode FFmpeg | **0 pass** | Digabung langsung dalam 1 pass composite bersama subtitle Remotion |

---

## 7. Rencana Validasi & Quality Gate (Split Laptop Ringan vs Colab)

Untuk menjaga laptop lokal (CPU-only) tetap ringan dan cepat saat pengembangan, pengujian dipisah menjadi **2 jalur**:

### A. Jalur Fast Local Tests (Laptop Lokal — Total `< 10 detik`, Tanpa Chromium/FFmpeg)
> **Status: SUDAH DIJALANKAN (semua hijau).**

1. **Unit Test Backend (`backend/tests/test_motion_cues.py`, ~1–2 detik):**
   - Command: `python -m pytest backend/tests/test_motion_cues.py -v`
   - Cakupan: validasi sanitasi & clamping `motion_cues` di `agent_hook.py` (maks 2 cue, durasi `2.5–5.5s`, `start_offset >= 3.5s`, anti-overlap ≥ `3.0s`, backward-compatible saat kosong atau `MOTION_GRAPHICS=0`), plus gate `_apply_motion_cues` dan signature kelima fungsi `render_*`.
   - Hasil: **11 test pass**.
2. **Type-Check & Unit Test `render-service` (`render-service/src/motion-templates.test.ts`, ~3–5 detik):**
   - Command: `cd render-service; npm run build; npm test`
   - Cakupan:
     - Generator HTML untuk 4 template (`stat_compare`, `checklist_steps`, `kinetic_punch`, `quote_callout`) menghasilkan `window.OPENER`, bebas `<section` slide fade, dan melakukan escaping karakter khusus (`<`, `>`, `"`, `&`, emoji).
     - Builder filtergraph FFmpeg menghasilkan `enable='between(t,start,end)'`, `eof_action=pass`, dan menempatkan subtitle Remotion di layer teratas (tanpa mengeksekusi binary Chromium/FFmpeg).
   - Hasil: `tsc` bersih, **12 test pass**.
3. **Preview Visual Instan (Laptop Lokal — `1 detik`):**
   - Buka langsung file HTML hasil generator di Chrome (`?debug=1`) untuk cek tipografi, kontras, dan ritme animasi GSAP tanpa proses render frame.
   - Bukti render nyata: `scratch/motion-smoke.ts` (headless Chrome → PNG sequence; frame `cutaway` opak, `overlay_card` transparan) → `omitBackground` terbukti bekerja.
   - Bukti fallback browser: smoke yang sama **tanpa** `PUPPETEER_EXECUTABLE_PATH` berhasil merender → `ensureBrowser({ chromeMode: "headless-shell" })` mengunduh dan memakai `node_modules/.remotion/chrome-headless-shell/<platform>/...`.
   - Bukti anti-leak: `scratch/motion-cleanup-smoke.ts` (cue ke-2 gagal dibuat) → **0 folder `bm-cue-*` tersisa**.
   - Frontend: `npm run build` (Vite) di `frontend/` → build hijau, tidak ada error JSX.

> Catatan: 6 test lama (`test_agent_hook.py::test_publish_and_override` + 5 test di `test_dynamic_captions.py`) gagal **sebelum** perubahan ini juga — dibuktikan dengan `git stash` lalu menjalankan ulang. Bukan regresi dari integrasi ini.

### B. Jalur E2E Render Smoke Test (Google Colab L4/A100/T4 — `~15–25 detik`)
> **Status: DITUNDA ke Colab (butuh GPU + stack Docker penuh).**

4. **End-to-End Smoke Test 1 Klip Pendek (10–15 detik):**
   - Jalankan di Colab setelah `git pull` + restart `render-service :3100` & `backend :8001`.
   - Prasyarat image Colab: `npm install` di `render-service` (butuh `gsap` + `puppeteer-core`), `apt-get install chromium ffmpeg`, dan `PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium`. Font woff2 sudah ikut ter-copy lewat `render-service/assets/`.
   - Harness lokal yang bisa dipakai langsung di Colab: `scratch/motion-smoke.ts` (render cue → PNG) dan `scratch/ffmpeg-composite-smoke.ts` (komposit 1-pass + sampling frame), keduanya memakai `buildOverlayFiltergraph()` yang sama dengan worker produksi.
   - Uji 1 klip dengan `stat_compare` (`cutaway`) + `checklist_steps` (`overlay_card`) + subtitle Remotion:
     - Verifikasi frame tepat di detik cue aktif (visual muncul bersih, subtitle tetap terbaca di safe zone bawah).
     - Verifikasi audio narasumber berjalan mulus tanpa putus (`-c:a copy`, *zero desync*).
     - Verifikasi `+faststart` aktif dan folder sementara `/tmp/bm-cue-*` otomatis terhapus.

---

## 8. Roadmap Eksekusi Bertahap

- [x] **Tahap 1:** Instalasi skill `bang-motion` v1.19.0 ke `.agents/skills/bang-motion/` + pembuatan preview `9:16`.
- [x] **Tahap 2:** Implementasi `motion-templates.ts`, `motion-renderer.ts`, `motion-ffmpeg.ts`, 1-pass FFmpeg composite di `render-worker.ts`, dan forwarding `motion_cues` di `backend/`.
- [x] **Tahap 3:** Integrasi toggle **Motion Graphics** (English UI) di Frontend Studio + bubble rerun Phase 5, plus env job `MOTION_GRAPHICS`. Auto-generasi `motion_cues` di prompt Groq Mode 1 masih opsional dan belum dikerjakan.
- [ ] **Tahap 4 (Opsional):** Mode *Custom HTML Cue* untuk Antigravity Mode 2 (saat butuh visual metafora khusus di luar 4 template standar).
- [ ] **E2E Colab:** Render 1 klip nyata dengan 2 cue + subtitle, verifikasi visual/audio/`faststart`.

### Cara mengirim `motion_cues` (Phase 3)

Agent Phase 3 (Antigravity Mode 2) menulis `motion_cues` per klip di `agent_clips_override.json`:

```json
{
  "start": 215.5,
  "end": 296.0,
  "title": "...",
  "motion_cues": [
    {
      "id": "cue_1",
      "template": "stat_compare",
      "mode": "cutaway",
      "start_offset": 8.4,
      "duration": 4.0,
      "anchor_phrase": "diskonnya jadi 750",
      "theme": "editorial_dark",
      "data": {
        "kicker": "PORTFOLIO RETURN 2026",
        "left_label": "DIM GLOBAL", "left_value": "-8%", "left_tone": "positive",
        "right_label": "FULL IHSG", "right_value": "-40%", "right_tone": "danger",
        "stamp": "SELISIH 32 PT",
        "footnote": "Data Rapat DPR - 31 Okt 2026"
      }
    }
  ]
}
```

Kunci `data` per template: `stat_compare` (kicker, left/right_label, left/right_value, left/right_tone, stamp, footnote) · `checklist_steps` (heading, items[]) · `kinetic_punch` (headline, subline) · `quote_callout` (value, context). Nilai di luar whitelist dibuang oleh sanitiser, bukan diedit diam-diam.

> **Sinkronisasi presisi:** sertakan `anchor_phrase` (2–5 kata yang persis diucapkan) agar backend menggeser `start_offset` ke detik kata itu (+/- 0.15 detik) — lihat `docs/BANG_MOTION_ANCHOR_SYNC_OPTIMIZATION.md`. Tanpa anchor, offset hasil kurasi dipakai apa adanya.
