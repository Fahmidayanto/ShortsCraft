# Explainer Studio — Modular Integration Plan (Rebrand `doorlessai/explainer-video` ke ShortsCraft)

> **Status:** Planned (Siap Eksekusi Bertahap)  
> **Upstream Source:** `doorlessai/explainer-video` (`v4.0.0`, Lisensi **MIT**, penggunaan internal)  
> **Prinsip Utama:** **100% Modul Terisolasi (Zero Collision)** — tidak menyentuh `render-service/`, `remotion/`, `routers/jobs.py`, `main.py`, `agent_hook.py`, `subtitles.py`, maupun `StudioClip.jsx`.  
> **Aturan Bahasa UI:** Seluruh teks UI di `frontend/` **WAJIB 100% English** (`FRONTEND_LANGUAGE_POLICY.md`).

---

## 1. Arsitektur & Batas Isolasi Sistem

Modul baru **Explainer Studio** berjalan sejajar dengan modul *SaaS Shorts* (`routers/saasshorts.py`) dan *Thumbnail Studio* (`routers/thumbnails.py`), berbagi infrastruktur Colab yang sudah ada (`:8001` FastAPI, Cloudflare Tunnel, FFmpeg, Chromium headless, dan `/content/ShortsCraft_Output`) tanpa menambah port tunnel baru.

| Layer | Modul Baru (Explainer Studio) | Modul Existing (Tidak Tersentuh) | Port / Endpoint |
|---|---|---|---|
| **Frontend UI** | `frontend/src/components/explainer/ExplainerStudioTab.jsx` (+ 1 tab di `App.jsx`) | `StudioClip.jsx`, `ClipGeneratorStudio` | `:5175` (Vite Dev) / Cloudflare Pages |
| **Backend API** | `backend/routers/explainer.py`, `backend/services/explainer_runner.py` (+ 2 baris `include_router` di `app.py`) | `routers/jobs.py`, `main.py`, `agent_hook.py`, `subtitles.py` | `:8001` (`/api/explainer/*`) |
| **Render Engine** | `explainer-engine/` (`core/` + `styles/` + `package.json` sendiri) | `render-service/` (`:3100`), `remotion/` | Subprocess lokal/Colab (tanpa daemon port tambahan) |
| **Output Storage** | `<OUTPUT_DIR>/explainer_<job_id>/` (di-serve otomatis lewat `/videos/explainer_<job_id>/...`) | `<OUTPUT_DIR>/<clip_job_id>/` | `/videos/explainer_<job_id>/final.mp4` |
| **Colab Runtime** | Langkah opsional `npm install` + `pip install edge-tts` di `ShortsCraft_Colab_A100.ipynb` | Pipeline `:3100` & `:8001` Clip Generator | Tunnel Cloudflare yang sama (`:8001`) |

### Alur Eksekusi End-to-End

1. **User di ShortsCraft UI (`Explainer Studio`)** memilih **Style** (dari katalog 132 style Three.js/Canvas), **Aspect Ratio** (`9:16` Shorts atau `16:9` YouTube), **Bahasa & Suara** (`en` / `id`), dan mengisi **Topik / Script / URL**.
2. **Frontend** mengirim `POST /api/explainer/generate` ke Backend `:8001` (Colab via Cloudflare Tunnel).
3. **Backend (`routers/explainer.py`)** membuat `job_id`, menyimpan state di `explainer_jobs` (terpisah dari `jobs` Clip Generator), dan menjalankan worker async lewat `explainer_runner.py`.
4. **Tahap 1 — Scripting & Payload (`explainer_runner.py`):**
   - Menghasilkan JSON scene-by-scene sesuai kontrak `styles/<style_id>/style.json` menggunakan LLM (Groq/Gemini) atau script manual dari user.
5. **Tahap 2 — QA Gate (`core/render/readcheck.mjs`):**
   - Validasi panjang teks, safe-zone, dan struktur payload sebelum render berat.
6. **Tahap 3 — Audio & Alignment (`core/audio/`):**
   - Sintesis voiceover (`edge-tts` gratis untuk `id-ID` & `en-US`, atau Kokoro/ElevenLabs opsional) + BGM + `mix_master.py` (`-14 LUFS`) + word-level timing alignment (`tts_align.py`).
7. **Tahap 4 — Frame Capture (`core/render/render-video.mjs`):**
   - Menjalankan `core/render/server.mjs` lokal + `playwright-core` (memakai Chromium headless Colab + WebGL `angle-egl`/`swiftshader`) untuk merender scene Three.js/Canvas frame-by-frame.
8. **Tahap 5 — Muxing FFmpeg (`core/build-film.mjs`):**
   - Menggabungkan frame PNG + audio mastered menjadi `final.mp4` (`1080x1920` atau `1920x1080`, `yuv420p`, `+faststart`) di `<OUTPUT_DIR>/explainer_<job_id>/final.mp4`.
9. **Frontend** melakukan polling `GET /api/explainer/status/{job_id}`, menampilkan progress & log live, lalu memutar dan menyediakan tombol download `/videos/explainer_<job_id>/final.mp4`.

---

## 2. Strategi Import & Rebranding (`explainer-engine/`)

Repo asli `doorlessai/explainer-video` berukuran ~204 MB karena `docs/` menyimpan trailer MP4 (15 MB), 169 thumbnail `.webp`, dan duplikat `docs/demos/`. Kita **hanya mengimpor engine & katalog kode** agar repo ShortsCraft tetap ramping.

### File yang Diimpor vs Dibuang

| Path di Upstream | Aksi | Alasan |
|---|---|---|
| `core/` (32 file, ~350 KB) | **IMPORT** → `explainer-engine/core/` | Inti runtime Three.js/Canvas, renderer Playwright, audio Python, CLI. |
| `styles/*/style.json`, `styles/*/STYLE.md`, `styles/*/demo/index.html` (132 style) | **IMPORT** → `explainer-engine/styles/` | Katalog 132 style visual + metadata + template scene. |
| `package.json` (`playwright-core`, `three`) | **IMPORT & REBRAND** → `explainer-engine/package.json` | Ubah `"name": "shortscraft-explainer-engine"`, hapus metadata plugin upstream. |
| `LICENSE` | **SIMPAN** → `explainer-engine/THIRD_PARTY_LICENSE.txt` | Kepatuhan lisensi MIT (tetap rapi meski pemakaian internal). |
| `docs/` (488 file, ~180 MB) | **BUANG** | Trailer MP4 15 MB, 169 `.webp`, dan duplikat demo GitHub Pages. |
| `.claude-plugin/`, `.cursor-plugin/`, `plugin.json`, `mcp_config.json`, `AGENTS.md` | **BUANG** | Konfigurasi plugin upstream yang tidak dipakai ShortsCraft. |

### Aturan Rebranding Internal
- Hapus watermark/teks `"doorlessai"` atau `"explainer-video"` di default outro/title jika ada di `core/runtime/` atau `core/build-film.mjs`; ganti default brand config menjadi `"ShortsCraft Explainer"` (bisa dioverride per request).
- Tambah `explainer-engine/node_modules/` dan `explainer-engine/.cache/` ke `.gitignore` root ShortsCraft.

---

## 3. Penyesuaian Teknis Engine (`explainer-engine/`)

### A. Reuse Chromium Headless Colab (`core/render/browser.mjs`)
- Pastikan `browser.mjs` mengecek environment variable secara berurutan sebelum gagal:
  1. `EXPLAINER_CHROME_PATH`
  2. `PUPPETEER_EXECUTABLE_PATH` / `CHROME_PATH`
  3. Cache Chromium Remotion (`render-service/node_modules/.remotion/chrome-headless-shell/...`)
  4. Default Playwright browser binary
- Tambahkan launch args WebGL-safe untuk Linux headless Colab (A100/T4/CPU):
  - `--no-sandbox`, `--disable-setuid-sandbox`, `--disable-dev-shm-usage`
  - Mode GPU (`EXPLAINER_GL=egl`, default di Colab GPU): `--use-gl=angle`, `--use-angle=egl`, `--enable-webgl`
  - Fallback CPU (`EXPLAINER_GL=swiftshader`): `--use-gl=angle`, `--use-angle=swiftshader`, `--enable-unsafe-swiftshader`

### B. Dukungan TTS Bahasa Indonesia & Inggris (\$0) (`core/audio/synth_audio.py`)
- Pertahankan backend audio upstream, dan tambahkan provider `edge_tts` sebagai default gratis multi-bahasa:
  - `id`: `id-ID-ArdiNeural` (pria), `id-ID-GadisNeural` (wanita)
  - `en`: `en-US-AndrewNeural` (pria), `en-US-AvaNeural` (wanita)
- Jika `edge-tts` tidak tersedia atau offline, fallback aman ke `espeak`/silent timed track dengan warning jelas di log.

### C. Katalog Index JSON (`explainer-engine/styles/catalog.json`)
- Jalankan `node core/scripts/build-catalog.mjs` sekali saat import untuk menghasilkan index ringan berisi `id`, `name`, `category`, `tags`, `aspect_support`, `engine` (`threejs` / `canvas`), dan `description` untuk semua 132 style.
- Backend cukup membaca 1 file `catalog.json` (in-memory cache) — tidak perlu memindai 132 folder setiap request.

---

## 4. Kontrak Backend API (`backend/routers/explainer.py`)

Mengikuti pola `backend/routers/saasshorts.py` dan keamanan `backend/routers/agent_hook.py`:

### State & Isolasi
- Dict state terpisah: `explainer_jobs: Dict[str, Dict[str, Any]] = {}` (tidak berbagi dict `jobs` milik Clip Generator).
- Semaphore terpisah: `explainer_semaphore = asyncio.Semaphore(1)` (maksimal 1 render 3D berat bersamaan agar GPU/RAM Colab stabil dan tidak mengganggu job lain).
- Validasi ketat: `_JOB_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{8,64}$")` + validasi `style_id` terhadap whitelist `catalog.json` (anti path-traversal).

### Endpoints (`/api/explainer/*`)

| Method & Path | Fungsi | Request / Response Ringkas |
|---|---|---|
| `GET /api/explainer/health` | Cek kesiapan engine di host/Colab | `{ ready, node_ok, playwright_ok, three_ok, styles_count, chrome_path }` |
| `GET /api/explainer/styles` | Daftar 132 style + filter kategori/pencarian | Query: `?category=&q=&engine=` → `{ total, categories[], styles[] }` |
| `POST /api/explainer/script` | Generate/preview naskah + scene plan via LLM (Groq/Gemini) sebelum render | Body: `{ topic, style_id, aspect, duration_sec, language, source_url? }` → `{ title, scenes[], estimated_duration }` |
| `POST /api/explainer/generate` | Enqueue render video explainer | Body: `{ topic, script_scenes?, style_id, aspect ("9:16"\|"16:9"), language ("id"\|"en"), voice, duration_sec, bgm_enabled }` → `{ job_id, status: "queued" }` |
| `GET /api/explainer/status/{job_id}` | Polling progress, fase aktif, log, dan URL video hasil | `{ job_id, status, phase, progress, logs[], video_url, error }` |
| `POST /api/explainer/cancel/{job_id}` | Hentikan proses render subprocess dengan bersih | `{ job_id, status: "cancelled" }` |

### Pemasangan di `backend/app.py` (Hanya 2 Baris)
```python
from routers.explainer import router as explainer_router
app.include_router(explainer_router)
```

---

## 5. Desain Frontend UI (`frontend/src/components/explainer/`)

> **Wajib 100% English UI** — semua label, tombol, placeholder, badge, status, dan pesan error menggunakan Bahasa Inggris.  
> **Wajib Mengikuti Design System Existing (Nordic Glacier)** — dilarang membuat tema gelap/neon baru atau stylesheet terpisah; seluruh komponen wajib memakai token & utility class existing dari [index.css](file:///d:/Project/Project%20Shortscraft/frontend/src/index.css), `frontend/src/tokens.css`, dan [tailwind.config.js](file:///d:/Project/Project%20Shortscraft/frontend/tailwind.config.js).

### Design System Parity (Wajib Dipakai)
- **Permukaan & Warna:** `bg-paper`, `bg-paper2`, `bg-paper3`, teks `text-ink` / `text-ink2` / `text-muted`, aksen `brass` (`--color-accent`), `coral`, status `ok` / `warn` / `danger`, border `border-rule` / `border-rule2`.
- **Class Komponen Existing (`index.css`):**
  - Kartu: `.card` / `.card-hover` (solid white `#ffffff`, `border: 1px solid var(--color-rule)`, `rounded-card`, shadow halus Nordic Glacier).
  - Tipografi & Micro-label: `.eyebrow` (mono uppercase micro-label), `.readout` (mono value chip untuk `9:16 · 60S · THREE.JS`), `font-display` / `font-body` / `font-mono` dengan `tabular-nums`.
  - Form & Tombol: `.input-field`, `.btn-primary` (pill `rounded-full` lowercase), `.btn-ghost` (pill hairline `border-rule2`).
- **Shared Primitives Existing:** Wajib reuse `Modal` (`components/ui/Modal`), `CustomSelect` (`components/ui/CustomSelect`), `PageTransition` (`components/ui/PageTransition`), dan ikon `lucide-react` — konsisten dengan `SaaShortsTab` dan `ThumbnailStudio`.
- **Responsif & Aksesibilitas:** Patuhi `font-size >= 16px` pada input mobile (`< 640px`), zero horizontal overflow, `:focus-visible` bawaan, dan tap target ≥ 44px.

### Struktur Komponen
- `frontend/src/components/explainer/ExplainerStudioTab.jsx` — container utama di dalam `PageTransition` (2-kolom desktop, 1-kolom mobile, layout identik dengan tab studio existing).
- `frontend/src/components/explainer/StyleCatalogModal.jsx` — memakai `Modal` existing untuk memilih 132 style dengan search `.input-field`, filter kategori (*3D Cinema*, *Editorial / Vox*, *Science & Math*, *Finance & Data*, *Map & History*, *Tech & Dev*), dan chip `.readout` (`THREE.JS` / `CANVAS`).
- `frontend/src/services/explainerService.js` — wrapper fetch (`getExplainerHealth`, `getExplainerStyles`, `generateExplainerScript`, `startExplainerJob`, `getExplainerStatus`, `cancelExplainerJob`) memakai `getApiUrl()` yang sama dengan Clip Generator.

### Fitur UI Inti
1. **Engine Readiness Banner:** Cek `GET /api/explainer/health`; jika engine belum terpasang di Colab, tampilkan kartu `.card` berstatus `warn` *(Engine not initialized on worker)* tanpa merusak tab lain.
2. **Input Panel (Kiri — `.card`):**
   - Topic / Prompt textarea (`.input-field`) + optional Reference URL (artikel / GitHub repo).
   - Style Selector card (menampilkan style terpilih + `.readout` badge + tombol `.btn-ghost` `browse 132 styles`).
   - Aspect Ratio toggle (`9:16 Vertical` vs `16:9 Landscape`), Language (`Indonesian` / `English`), Voice selector (`CustomSelect`), Target Duration (`30s` / `60s` / `90s`), BGM toggle.
   - 2 tombol aksi: `.btn-ghost` (`draft script`) dan `.btn-primary` (`render explainer video`).
3. **Preview & Progress Panel (Kanan — `.card`):**
   - 5-step phase bar bergaya existing: `1. Script` → `2. QA Check` → `3. Audio & TTS` → `4. 3D/Canvas Render` → `5. Final MP4`.
   - Collapsible live log stream (`.font-mono`) + tombol `.btn-ghost` (`cancel render`).
   - HTML5 `<video>` player + tombol `.btn-primary` (`download mp4`) saat `status === "completed"`.

### Pemasangan di `frontend/src/App.jsx`
- Tambah 1 item navigasi sidebar (`Explainer Studio`) dengan ikon `Layers` atau `Clapperboard` (`lucide-react`) memakai pola tombol navigasi sidebar existing sejajar dengan `SaaS Shorts` dan `Thumbnails`.
- Export `ExplainerStudioTab` dari `frontend/src/components/index.js`.

---

## 6. Integrasi Google Colab (`ShortsCraft_Colab_A100.ipynb`)

1. **Cell 3 / Cell 5 (Install Dependencies — Opsional & Non-Blocking):**
   - Tambah flag `INSTALL_EXPLAINER_ENGINE = True`.
   - Jika `True` dan folder `/content/ShortsCraft/explainer-engine` ada:
     ```bash
     cd /content/ShortsCraft/explainer-engine && npm install --no-audit --no-fund
     /content/shortscraft-venv/bin/pip install -q edge-tts
     ```
2. **Cell 7 (Env Backend `:8001`):**
   - Tambahkan 2 env var baru pada `be_env`:
     - `EXPLAINER_ENGINE_DIR=/content/ShortsCraft/explainer-engine`
     - `EXPLAINER_GL=egl` (otomatis `swiftshader` jika GPU tidak terdeteksi)
   - Arahkan `EXPLAINER_CHROME_PATH` ke binary Chromium headless Remotion yang sudah terunduh agar tidak download Chromium 2 kali.
3. **Zero Tunnel Change:** Semua endpoint `/api/explainer/*` dan `/videos/explainer_*/*` langsung tersedia di URL `trycloudflare.com` yang sama.

---

## 7. Urutan Eksekusi Bertahap & Validasi

| Fase | Deliverables | Validasi Ringan (Lokal) |
|---|---|---|
| **Phase 1 — Engine Import** | Salin `core/` + `styles/` (tanpa `docs/`) ke `explainer-engine/`, rebrand `package.json`, generate `catalog.json`, update `.gitignore`, tambah adapter `browser.mjs` & `edge-tts`. | `node -e` validasi `catalog.json` (132 style terbaca), cek `git status` tidak ada file > 5 MB atau `docs/` upstream. |
| **Phase 2 — Backend Router** | Buat `backend/services/explainer_runner.py`, `backend/routers/explainer.py`, mount 2 baris di `backend/app.py`, buat `backend/tests/test_explainer_router.py`. | `python -m pytest backend/tests/test_explainer_router.py backend/tests/test_motion_cues.py -v` (pastikan Clip Generator 73 test tetap 100% hijau). |
| **Phase 3 — Frontend Studio** | Buat `explainerService.js`, `ExplainerStudioTab.jsx`, `StyleCatalogModal.jsx`, pasang tab `Explainer Studio` di `App.jsx` (100% English UI). | `cd frontend; npm run build` (`✓ built`, 0 error, 0 teks non-English). |
| **Phase 4 — Colab Setup & E2E** | Update `ShortsCraft_Colab_A100.ipynb` (Cell install + env `EXPLAINER_ENGINE_DIR` & `EXPLAINER_GL`), push ke `origin/main`. | Manual test oleh user di Colab: 1 video 15–30 detik (`9:16`, gaya `vox-halftone` atau `finance-diorama-3d`) + pastikan Clip Generator tetap berjalan normal. |

---

## 8. Definition of Done

1. Seluruh 132 style terbaca di `GET /api/explainer/styles` dan tampil di UI `Explainer Studio` (100% English).
2. `backend/tests/test_motion_cues.py` (73 tests) dan `render-service` (64 tests) tetap **100% pass** tanpa regresi.
3. `frontend` `npm run build` lulus tanpa error.
4. Tidak ada file binary besar (`docs/trailer/*.mp4`, `node_modules/`) yang ikut ter-commit ke Git.
5. 1 render E2E di Colab menghasilkan `final.mp4` playable dengan audio tersinkronisasi dan visual Three.js/Canvas tidak hitam.
