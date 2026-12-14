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
| **Phase 3: AI Analysis** | Antigravity Mode 2 (`watch_hook.py --agent`) / Groq Mode 1 | `transcript.json` | Memilih `N` klip + menyusun `motion_cues[]` (jumlah cue dinamis per guardrail waktu, 3–5 detik, tepat di timestamp angka/poin/punchline) | `agent_clips_override.json` → `POST /api/agent-hook/submit/{job_id}` → `clips_plan.json` |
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
- **Jumlah cue per klip:** dinamis — dibatasi guardrail waktu, bukan angka mati. `BANG_MOTION_MAX_CUES` opsional: kosong/`0` = tanpa batas keras, `auto` = `max(2, floor((clip_duration - 5.0) / 7.0))`, angka = batas keras. (Lihat `docs/BANG_MOTION_OPT1_DYNAMIC_CUES.md`.)
- **Durasi per cue:** `2.5s – 5.5s` (di-clamp otomatis).
- **Anti-tabrakan dengan Auto-Hook:** `start_offset >= 3.5` detik (agar tidak menimpa hook judul di 0–3 detik pertama) dan `start_offset + duration <= clip_duration - 1.5`.
- **Anti-overlap antar-cue:** jarak minimal `3.0` detik untuk `cutaway`, `1.5` detik untuk `overlay_card`; bila berdekatan, dipakai jarak terbesar.
- **Mode tampilan (`mode`):**
  - `cutaway`: layar penuh `1080×1920` (dengan transisi whip/push masuk-keluar, audio narasumber tetap berjalan).
  - `overlay_card`: latar transparan (`omitBackground: true`), kartu/grafik melayang di zona aman atas-tengah (`y: 18%–62%`) sehingga wajah pembicara dan subtitle di bawah (`y: 68%–84%`) tetap terbaca jelas.
- **Surface (`theme`):** `warm_light` · `clean_dark` · `light_grid` · `dark_grid` (default `clean_dark`). Nilai lama `editorial_dark` dipetakan ke `clean_dark`.
- **Cue kustom (`custom_html`):** opsional, **default mati**. Butuh `ALLOW_CUSTOM_MOTION_HTML=1` di render service; payload disaring dua lapis (backend + render service) dan request jaringan diblokir saat render. (Lihat `docs/BANG_MOTION_OPT5_CUSTOM_HTML_CUES.md`)

### Env Render Service (encoder)
- `FFMPEG_HWACCEL`: `none` → komposit PNG cue memakai `libx264` langsung tanpa mencoba `h264_nvenc`. Nilai lain (`cuda`/`auto`/kosong) → NVENC dicoba 1×, kegagalan dicache per proses sehingga klip berikutnya tidak mengulang spawn FFmpeg yang pasti gagal (A100 tidak punya NVENC).
- `FFMPEG_NVENC_PRESET`: `p1`–`p7`, default `p3`.
- `X264_PRESET`: whitelist preset x264, default `superfast`. Dipakai untuk fallback komposit `libx264` **dan** untuk `x264Preset` Remotion pada jalur `renderMedia()`. (Lihat `docs/BANG_MOTION_OPT6_REMOTION_CONSOLIDATION.md`)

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
   - Generator HTML+CSS+GSAP untuk **11 template** (`stat_compare`, `checklist_steps`, `kinetic_punch`, `quote_callout`, `article_highlight`, `terminal_insert`, `timeline_progress`, `cause_effect`, `mini_callout`, `speaker_strap`, `custom_html`) dengan stage terkunci `1080×1920`.
   - **4 surface editorial** (`warm_light`, `clean_dark`, `light_grid`, `dark_grid`) lewat field `theme`: 1 aksen flat per surface, nol neon/glow, nol color wash.
   - **Rig kamera** `cameraRigJs()`: focus-in (blur optik) → drift → pull-back, jadi transisi pembicara→motion tidak lagi hard-cut.
   - **Kinetic typography (OPT7):** `kinetic_punch` memecah headline jadi span per kata dengan mask-reveal (`yPercent:110` → 0, stagger 0.05–0.11s), baris konteks mono uppercase lebih dulu, dan `accent_word` hanya honoured kalau kata itu ada di headline.
   - **Tipografi (OPT8):** display multi-kata memakai `Space Grotesk 700` (proporsi huruf seimbang untuk teks Indonesia), ukuran headline auto-fit `92px–164px` via `punchFontSizePx()`, kata inti memakai warna aksen flat (bukan garis bawah), dan konteks atas menerima `subline` **atau** `kicker`.
   - **Safe-zone & auto-fit nilai (OPT9):** `.display` (nilai `stat_compare`) memakai `Space Grotesk 700` + auto-fit `statValueFontSizePx()` (`58px–124px`), dua nilai non-angka dapat bar proporsional (42% / 78%), area `stat_compare` naik ke `top:23%` (konten selesai di ~68%, zona subtitle `72%–88%` bersih), dan panel `cutaway` di-center lewat `.mode-cutaway .safe`.
   - **Speaker strap (OPT7):** template `speaker_strap` (`title`, `subtitle`, `tag`) khusus `overlay_card`, di zona atas, wipe masuk + fade isi.
   - **Custom cue** `custom_html` (OPT5): `validateCustomCuePayload()` (ukuran + pola berbahaya/non-determinisme), `buildCustomMotionHtml()` fail-closed, flag `ALLOW_CUSTOM_MOTION_HTML` (default mati).
   - **Variasi gerak (OPT10):** satu bahasa gerak per klip lewat `personality` (`calm`/`firm`/`energetic`), pintu masuk `entrance` (5 varian, deterministik per indeks, dua template beruntun diputar), pintu keluar `exit` (`pull_back`/`fade`/`slide_out`). State masuk/keluar ditulis sebagai `var MOTION` / `var ENTRANCE` / `var EXIT` di halaman cue, jadi tetap seek-safe. Ikon tampil sebagai SVG inline (24 ikon + 34 alias emoji), tidak pernah sebagai karakter emoji.
   - `escapeHtml()` dipakai untuk seluruh string input (anti-XSS/injection).
   - GSAP **di-bundle lokal** (`node_modules/gsap/dist/gsap.min.js`), bukan CDN, agar render di Colab/Docker tidak bergantung jaringan.
   - Font di-embed sebagai data URI dari `render-service/assets/fonts/*.woff2` (Syne 800, Space Grotesk 500/700, Instrument Serif 400, JetBrains Mono 500) → render deterministik tanpa unduhan saat runtime.
   - `sanitizeMotionCues()` jadi satu-satunya gerbang validasi cue (dipakai server **dan** worker).

2. **`render-service/src/motion-renderer.ts` *(BARU — selesai)***
   - Satu instance Headless Chromium (`puppeteer-core`). Resolusi binary berurutan: `PUPPETEER_EXECUTABLE_PATH` / `CHROME_PATH` → `ensureBrowser({ chromeMode: "headless-shell" })` (browser milik Remotion, unduh otomatis bila belum ada) → fallback path cache `node_modules/.remotion/chrome-headless-shell/<platform>/...`.
     - Catatan: `ensureBrowser()` di Remotion 4.0.523 memperlakukan `browserExecutable` sebagai **path absolut**; mengoper string seperti `"chrome-headless-shell"` membuat fungsi itu melempar error "path doesn't exist". Karena itu `browserExecutable` sengaja dibiarkan kosong dan mode-nya disetel lewat `chromeMode`.
   - Untuk tiap cue: `page.setContent(html)` → tunggu `window.OPENER.ready` + `document.fonts.ready` → loop deterministik `OPENER.seek(i/fps)` → **tunggu 2× `requestAnimationFrame`** (agar screenshot menangkap paint terbaru, kontrak `export-frames.mjs`) → `page.screenshot({ omitBackground: cue.mode === 'overlay_card' })`.
   - **Render paralel (OPT2):** 1 instance Chromium, tiap cue memakai tab sendiri (`browser.newPage()`, ditutup di `finally`). Worker pool berbatas lewat `MOTION_RENDER_CONCURRENCY` (default `min(cueCount, 3)`), hasil disimpan per-index sehingga **urutan output = urutan input** (indeks input FFmpeg tetap deterministik). Frame ditulis ke `/tmp/bm-cue-<id>-*/f%05d.png`. Bila satu cue gagal, seluruh folder cue yang sudah terlanjur dibuat pada batch tersebut **dihapus** sebelum error dilempar (tidak ada leak `/tmp`).
     - Detail: `docs/BANG_MOTION_OPT2_PARALLEL_RENDERER.md`.

3. **`render-service/src/motion-ffmpeg.ts` *(BARU — selesai)***
   - `buildOverlayFiltergraph(cues)` → filtergraph 1-pass, cue berada di **bawah** layer subtitle.
   - `buildCueInputArgs(cue)` → input FFmpeg `-itsoffset <start> -framerate <fps> -i <pattern>`.

4. **`render-service/src/render-worker.ts` & `render-service/src/server.ts` *(EDIT — selesai)***
   - `RenderParams.props.motionCues?: MotionCue[]` + schema Zod `motionCueSchema`.
   - `compositePngOverlayWithFfmpeg()` menerima `cueOverlays`; urutan layer: `[0:v]` base → `[2..k:v]` cue → `[1:v]` subtitle (teratas).
   - Kegagalan render cue tidak menggagalkan render: cue dilewati, klip tetap selesai.

4b. **`render-service/src/ffmpeg-encoder.ts` *(BARU — selesai, OPT6 Tahap A)***
   - `resolveFfmpegEncoderConfig(env)` → `{ tryNvenc, nvencPreset, x264Preset }` dari `FFMPEG_HWACCEL`, `FFMPEG_NVENC_PRESET`, `X264_PRESET`.
   - `shouldTryNvenc(env)` + `noteNvencFailure()`: kegagalan NVENC pertama di-cache di modul, jadi klip berikutnya tidak mengulang spawn FFmpeg yang pasti gagal.
   - Helper dipisah dari `render-worker.ts` karena file itu mengimpor `server.ts` yang memanggil `app.listen()` saat module dimuat, sehingga unit test akan menyalakan server render.
   - Detail: `docs/BANG_MOTION_OPT6_REMOTION_CONSOLIDATION.md`.

5. **`render-service/package.json` + `Dockerfile` *(EDIT — selesai)***
   - Dependency baru: `gsap`, `puppeteer-core` (tidak mengunduh browser).
   - `Dockerfile` menyalin `render-service/assets/` agar font woff2 tersedia di image.

### B. `backend/` (Python / FastAPI — Port `:8001`)

6. **`backend/hooks/agent_hook.py` *(EDIT — selesai)***
   - `sanitize_motion_cues()` (Python): jumlah cue **dinamis** (lihat `BANG_MOTION_MAX_CUES` di bagian Guardrails), durasi 2.5–5.5s, `start_offset >= 3.5`, jarak antar cue adaptif (cutaway 3.0s / overlay_card 1.5s → ambil terbesar), tail guard 1.5s, whitelist **9 template**, whitelist **4 surface** (`theme`; nilai tak dikenal/lama → `clean_dark`), batas panjang teks.
   - `submit_agent_clips()` menyimpan `motion_cues` yang sudah disanitasi; nilai mentah dibuang.

6b. **`backend/hooks/watch_hook.py` & `backend/services/marketing_campaign.py` *(EDIT — selesai, OPT3)***
   - **Mode 1 (Groq fallback)** ikut menghasilkan cue: prompt Groq di `generate_platform_captions_llm()` meminta `motion_cues` + `anchor_phrase` (template/mode/`start_offset`/`duration`/`data`), dan parser mengembalikan list apa adanya.
   - `build_cue_timeline()` memberi model jam **relatif terhadap awal klip** (`[0.0-8.0] teks`) supaya cue bisa ditempatkan pada detik yang benar.
   - Gate env `ENABLE_GROQ_MOTION_CUES` (default aktif) untuk mematikan permintaan cue.
   - Sanitasi tetap satu gerbang: `submit_agent_clips()` membersihkan cue Mode 1 dengan durasi klip yang benar.
   - Prompt Groq juga menyebut **9 template** + field `theme` (4 surface) + payload `data` per template (OPT4).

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
   - Cakupan: validasi sanitasi & clamping `motion_cues` di `agent_hook.py` (jumlah cue dinamis, durasi `2.5–5.5s`, `start_offset >= 3.5s`, anti-overlap adaptif, whitelist 9 template + 4 surface, backward-compatible saat kosong atau `MOTION_GRAPHICS=0`), plus gate `_apply_motion_cues` dan signature kelima fungsi `render_*`, plus jalur Mode 1 (`watch_hook.auto_curate_hypit_clip`) dengan Groq JSON dimock.
   - Hasil: **39 test pass**.
2. **Type-Check & Unit Test `render-service` (`render-service/src/motion-templates.test.ts`, ~3–5 detik):**
   - Command: `cd render-service; npm run build; npm test`
   - Cakupan:
     - Generator HTML untuk **9 template** menghasilkan `window.OPENER`, bebas `<section` slide fade, dan melakukan escaping karakter khusus (`<`, `>`, `"`, `&`, emoji).
     - Builder filtergraph FFmpeg menghasilkan `enable='between(t,start,end)'`, `eof_action=pass`, dan menempatkan subtitle Remotion di layer teratas (tanpa mengeksekusi binary Chromium/FFmpeg).
     - Resolusi konkurensi paralel (`MOTION_RENDER_CONCURRENCY`) + fallback path browser Remotion.
     - 4 surface theme masuk ke halaman, rig kamera (focus-in + pull-back) ada, **nol URL eksternal & nol `radial-gradient`** di semua template.
   - Hasil: `tsc` bersih, **28 test pass**.
3. **Preview Visual Instan (Laptop Lokal — `1 detik`):**
   - Buka langsung file HTML hasil generator di Chrome (`?debug=1`) untuk cek tipografi, kontras, dan ritme animasi GSAP tanpa proses render frame.
   - Bukti render nyata: `scratch/motion-smoke.ts` (headless Chrome → PNG sequence; frame `cutaway` opak, `overlay_card` transparan) → `omitBackground` terbukti bekerja.
   - Bukti fallback browser: smoke yang sama **tanpa** `PUPPETEER_EXECUTABLE_PATH` berhasil merender → `ensureBrowser({ chromeMode: "headless-shell" })` mengunduh dan memakai `node_modules/.remotion/chrome-headless-shell/<platform>/...`.
   - Bukti anti-leak: `scratch/motion-cleanup-smoke.ts` (cue ke-2 gagal dibuat) → **0 folder `bm-cue-*` tersisa**.
   - Bukti paralel: smoke yang sama menjalankan 3 cue sekaligus (concurrency 3) → urutan selesai `third → second → first`, urutan keluar tetap `first → second → third`.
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
- [x] **Tahap 3:** Integrasi toggle **Motion Graphics** (English UI) di Frontend Studio + bubble rerun Phase 5, plus env job `MOTION_GRAPHICS`.
- [x] **OPT1 (Dynamic Cues):** Guardrail jumlah cue jadi dinamis (`BANG_MOTION_MAX_CUES`), gap antar-cue adaptif per mode. → `docs/BANG_MOTION_OPT1_DYNAMIC_CUES.md`
- [x] **Anchor Sync:** `anchor_phrase` di-snapping ke transcript (word-level, ±0.15s). → `docs/BANG_MOTION_ANCHOR_SYNC_OPTIMIZATION.md`
- [x] **OPT2 (Parallel Renderer):** Worker pool tab paralel di `motion-renderer.ts` + `MOTION_RENDER_CONCURRENCY`, urutan output tetap input order. → `docs/BANG_MOTION_OPT2_PARALLEL_RENDERER.md`
- [x] **OPT3 (Mode 1 Auto Cues):** Groq Mode 1 ikut menghasilkan `motion_cues` + `anchor_phrase` (prompt Groq + timeline klip-relative), gate env `ENABLE_GROQ_MOTION_CUES`. → `docs/BANG_MOTION_OPT3_MODE1_AUTO_CUES.md`
- [x] **OPT4 (Template Expansion):** 5 template editorial baru + 4 surface theme + rig kamera sinematik (focus-in → pull-back). → `docs/BANG_MOTION_OPT4_TEMPLATE_EXPANSION.md`
- [x] **OPT5 (Custom HTML Cue):** Cue `custom_html` (HTML/CSS/GSAP sendiri) untuk Mode 2, dua lapis screening + sandbox jaringan + flag `ALLOW_CUSTOM_MOTION_HTML`. → `docs/BANG_MOTION_OPT5_CUSTOM_HTML_CUES.md`
- [x] **OPT6 Tahap A (FFmpeg Encoder & Env Consistency):** `FFMPEG_HWACCEL=none` langsung ke `libx264`, kegagalan NVENC di-cache per proses, `X264_PRESET` dipakai di komposit fallback **dan** `renderMedia()`. → `docs/BANG_MOTION_OPT6_REMOTION_CONSOLIDATION.md`
- [x] **OPT7 (Kinetic Typography):** `kinetic_punch` split kata + mask-reveal stagger, `accent_word` (hanya kalau kata itu ada), template `speaker_strap`, dan `lead_in` default 0.20s. → `docs/BANG_MOTION_OPT7_KINETIC_TYPOGRAPHY.md`
- [x] **OPT8 (Typography Polish):** display multi-kata ke `Space Grotesk 700`, auto-fit ukuran headline (92–164px), kata inti warna aksen flat, fallback `kicker` untuk konteks atas. → `docs/BANG_MOTION_OPT8_TYPOGRAPHY_POLISH.md`
- [x] **OPT9 (Layout Safe-Zone):** `.display` ke `Space Grotesk 700` + auto-fit nilai (`58–124px`), bar non-angka proporsional, `stat_compare` naik ke zona aman subtitle, panel `cutaway` di-center. → `docs/BANG_MOTION_OPT9_LAYOUT_SAFEZONE_FIX.md`
- [x] **OPT10 (Variasi Cue, Ikon SVG, Personality Gerak):** prompt pakai tabel pemetaan isi-ke-template + aturan ritme, `diversify_motion_cues()`/`diversifyMotionCues()` (paritas teruji), field `personality`/`entrance`/`exit`, pustaka 24 ikon SVG inline (emoji hanya alias), 6 template baru (`big_number`, `donut_progress`, `bar_compare`, `icon_grid`, `reaction_burst`, `lower_third`), dan transisi keluar lewat varian exit. → `docs/BANG_MOTION_OPT10_VARIETY_ICONS_PERSONALITY.md`
- [ ] **OPT6 Tahap B (Konsolidasi Remotion `<Sequence>`):** Template standar dirender dalam 1× pass `renderFrames()` bersama subtitle (Puppeteer khusus `custom_html`). Menunggu keputusan, verifikasi hanya E2E di Colab.
- [x] **Tahap 4 (Custom HTML Cue):** Mode *Custom HTML Cue* untuk Antigravity Mode 2 (visual metafora khusus di luar template standar). → `docs/BANG_MOTION_OPT5_CUSTOM_HTML_CUES.md`
- [ ] **E2E Colab:** Render 1 klip nyata dengan 2 cue + subtitle, verifikasi visual/audio/`faststart`, plus benchmark `serial vs parallel`.

### Cara mengirim `motion_cues` (Phase 3)

Agent Phase 3 (Antigravity Mode 2) menulis `motion_cues` per klip di `agent_clips_override.json`. **Mode 1 (Groq fallback)** kini menulis bentuk yang sama lewat jalur otomatis (`watch_hook.auto_curate_hypit_clip()` → `submit_agent_clips()`), dengan `start_offset` relatif terhadap awal klip dan `anchor_phrase` diambil dari timeline transkrip:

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

Kunci `data` per template: `stat_compare` (kicker, left/right_label, left/right_value, left/right_tone, stamp, footnote) · `checklist_steps` (heading, items[]) · `kinetic_punch` (headline, subline, accent_word, punch_words[]) · `quote_callout` (value, context) · `article_highlight` (source, headline, highlight, body[], byline) · `terminal_insert` (title, command, lines[], success, word) · `timeline_progress` (kicker, steps[], notes[]) · `cause_effect` (cause_title, cause_text, arrow_label, effect_title, effect_text) · `mini_callout` (kicker, value, label) · `speaker_strap` (title, subtitle, tag). Nilai di luar whitelist dibuang oleh sanitiser, bukan diedit diam-diam.

Field `theme` opsional: `warm_light` · `clean_dark` · `light_grid` · `dark_grid` (default `clean_dark`; nilai lama `editorial_dark` dipetakan ke `clean_dark`).

Field `lead_in` opsional (cue): detik sebelum kata kunci diucapkan (default `0.20` = 6 frame @ 30fps, rentang 0.0–1.0). Cue boleh menimpanya sendiri; nilai rusak kembali ke default.

> **Sinkronisasi presisi:** sertakan `anchor_phrase` (2–5 kata yang persis diucapkan) agar backend menggeser `start_offset` ke detik kata itu (+/- 0.15 detik) — lihat `docs/BANG_MOTION_ANCHOR_SYNC_OPTIMIZATION.md`. Tanpa anchor, offset hasil kurasi dipakai apa adanya.
