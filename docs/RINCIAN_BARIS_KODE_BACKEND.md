# Rincian Baris Kode Backend ShortsCraft

> Dokumentasi audit dan inventarisasi baris kode (*Lines of Code* / LOC) per modul, folder service, dan tipe file pada direktori `backend/` ShortsCraft.
> **Tanggal Audit:** 20 Oktober 2026  
> **Basis Audit:** File terlacak Git (*git-tracked source files*), tidak termasuk artefak cache/build (`__pycache__`, `.pytest_cache`, `uploads/`).

---

## 1. Ringkasan Total Baris per Folder (Urut Terbanyak)

| No | Folder | Baris (Sebelum) | Baris (Sesudah) | Selisih | Jumlah File | Rincian Tipe File |
| :---: | :--- | :---: | :---: | :---: | :---: | :--- |
| 1 | **`routers/`** | **7.751** | **7.514** | **-237** | 9 | `.py`: 7.514 baris (9 file) |
| 2 | **`pipeline/`** | **7.700** | **7.700** | 0 | 17 | `.py`: 7.700 baris (17 file) |
| 3 | **`cloud/`** | **6.577** | **6.577** | 0 | 27 | `.py`: 6.327 baris (24 file)<br>`.txt`: 184 baris (2 file)<br>`(no ext)`: 66 baris (1 file) |
| 4 | **`engine/`** | **4.848** | **4.848** | 0 | 8 | `.py`: 4.848 baris (8 file) |
| 5 | **`services/`** | **4.600** | **4.601** | **+1** | 17 | `.py`: 4.601 baris (17 file) |
| 6 | **`(root backend)`** | **3.870** | **3.870** | 0 | 12 | `.py`: 2.504 baris (2 file)<br>`.md`: 485 baris (1 file)<br>`(no ext)`: 279 baris (4 file)<br>`.example`: 78 baris (1 file)<br>`.ini`: 41 baris (1 file)<br>`.json`: 26 baris (1 file)<br>`.txt`: 33 baris (2 file) |
| 7 | **`tests/`** | **3.196** | **3.197** | **+1** | 28 | `.py`: 3.163 baris (27 file)<br>`.json`: 34 baris (1 file) |
| 8 | **`hooks/`** | **1.011** | **1.011** | 0 | 4 | `.py`: 1.011 baris (4 file) |
| 9 | **`mcp/`** | **906** | **906** | 0 | 4 | `.py`: 906 baris (4 file) |
| 10 | **`core/`** | **386** | **386** | 0 | 5 | `.py`: 386 baris (5 file) |
| 11 | **`cli/`** | **296** | **296** | 0 | 3 | `.py`: 234 baris (1 file)<br>`.md`: 32 baris (1 file)<br>`.toml`: 30 baris (1 file) |
| 12 | **`schemas/`** | **265** | **265** | 0 | 3 | `.py`: 265 baris (3 file) |
| 13 | **`alembic/`** | **209** | **209** | 0 | 3 | `.py`: 187 baris (2 file)<br>`.mako`: 22 baris (1 file) |
| 14 | **`assets/`** | **46** | **46** | 0 | 2 | `.py`: 46 baris (1 file)<br>`.png`: 0 baris *(gambar biner)* |
| 15 | **`data/`** | **23** | **23** | 0 | 4 | `.json`: 23 baris (4 file) |
| 16 | **`fonts/`** | **16** | **16** | 0 | 3 | `.conf`: 16 baris (1 file)<br>`.ttf`: 0 baris *(font biner, 2 file)* |
| **TOTAL** | | **41.291 baris** | **41.056 baris** | **-235** | **146 file** | *(Eksklusif file teks/kode sumber)* |

---

## 2. Total Baris per Tipe File di Seluruh `backend/` (Urut Terbanyak)

| Tipe / Ekstensi | Baris (Sebelum) | Baris (Sesudah) | Selisih | Jumlah File | Persentase Baris | Deskripsi |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **`.py`** | **40.042** | **39.807** | **-235** | 124 | 96.96% | Sumber kode utama Python (FastAPI, Pipeline, Core, dll.) |
| **`.md`** | **517** | **517** | 0 | 2 | 1.26% | Dokumentasi Markdown (`README.md`, `cli/README.md`) |
| **`(no ext)`** | **345** | **345** | 0 | 5 | 0.84% | `Dockerfile`, `LICENSE`, `.dockerignore`, `.gitignore` |
| **`.txt`** | **217** | **217** | 0 | 4 | 0.53% | `requirements.txt`, daftar domain email sekali pakai |
| **`.json`** | **83** | **83** | 0 | 6 | 0.20% | Konfigurasi server & metadata aplikasi sosial |
| **`.example`** | **78** | **78** | 0 | 1 | 0.19% | Template variabel environment (`.env.example`) |
| **`.ini`** | **41** | **41** | 0 | 1 | 0.10% | Konfigurasi database migrasi Alembic (`alembic.ini`) |
| **`.toml`** | **30** | **30** | 0 | 1 | 0.07% | Konfigurasi build packaging CLI (`pyproject.toml`) |
| **`.mako`** | **22** | **22** | 0 | 1 | 0.05% | Template generator script migrasi Alembic |
| **`.conf`** | **16** | **16** | 0 | 1 | 0.04% | Konfigurasi mapping font Remotion / FFmpeg |
| **`.png` / `.ttf`** | *0 baris* | *0 baris* | 0 | 3 | 0.00% | File binary aset (watermark & font Anton/NotoSerif) |

---

## 3. Rincian Detail Setiap File per Folder

### 3.1. Folder `routers/` (Sebelum: 7.751 baris | Sesudah: 7.514 baris | Selisih: -237)
Berisi endpoint HTTP FastAPI untuk klip, antrean pekerjaan, publikasi sosial, dan rendering.

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih | Fungsi Utama |
| :---: | :--- | :---: | :---: | :---: | :---: | :--- |
| 1 | `routers/jobs.py` | `.py` | 2.838 | **2.683** | **-155** | Siklus hidup background job, status rendering, dan polling |
| 2 | `routers/clips.py` | `.py` | 1.731 | **1.730** | **-1** | Manajemen pemotongan, ekspor, dan edit klip vertikal |
| 3 | `routers/social.py` | `.py` | 830 | **803** | **-27** | Penjadwalan publikasi akun sosial media & webhook |
| 4 | `routers/saasshorts.py` | `.py` | 715 | **711** | **-4** | Endpoint generasi otomatis shorts UGC & talking-head |
| 5 | `routers/thumbnails.py` | `.py` | 664 | **649** | **-15** | Ekstraksi dan styling thumbnail cover video |
| 6 | `routers/projects.py` | `.py` | 422 | **416** | **-6** | CRUD metadata project dan riwayat sesi pengguna |
| 7 | `routers/subtitles.py` | `.py` | 384 | **355** | **-29** | Manajemen style preset subtitel dan export ASS/Remotion |
| 8 | `routers/health.py` | `.py` | 91 | 91 | 0 | Healthcheck server, metrik status database & Redis |
| 9 | `routers/hypit.py` | `.py` | 76 | 76 | 0 | Endpoint integrasi service Hypit audio/voice |

---

### 3.2. Folder `pipeline/` (Total: 7.700 baris)
Engine analitik video, deteksi wajah MediaPipe/YOLO, reframing 9:16, dan orkestrasi subtitle dinamis.

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih | Fungsi Utama |
| :---: | :--- | :---: | :---: | :---: | :---: | :--- |
| 1 | `pipeline/dynamic_captions.py` | `.py` | 2.893 | 2.893 | 0 | Engine generator timing kata, anchoring koordinat, dan side-punch |
| 2 | `pipeline/reframe_v2.py` | `.py` | 709 | 709 | 0 | Algoritma reframing horizontal-to-vertical (9:16) cerdas |
| 3 | `pipeline/clip_selection.py` | `.py` | 641 | 641 | 0 | Seleksi highlight klip viral berbasis transcript LLM |
| 4 | `pipeline/spatial_layout.py` | `.py` | 503 | 503 | 0 | Komputasi bounding box spasial pembicara & visual |
| 5 | `pipeline/screencast_layout.py` | `.py` | 320 | 320 | 0 | Layout khusus video demo layar (screen recording) |
| 6 | `pipeline/punch_in.py` | `.py` | 304 | 304 | 0 | Efek zoom-in/punch-in otomatis pada punchline kata kunci |
| 7 | `pipeline/camera_inset.py` | `.py` | 291 | 291 | 0 | Layout Picture-in-Picture (PiP) inset kamera wajah |
| 8 | `pipeline/active_speaker.py` | `.py` | 290 | 290 | 0 | Deteksi audio-visual pembicara aktif via syncnet/landmark |
| 9 | `pipeline/split_layout.py` | `.py` | 279 | 279 | 0 | Layout split-screen 2 pembicara secara simultan |
| 10 | `pipeline/panel_layout.py` | `.py` | 274 | 274 | 0 | Penataan panel multi-kamera atas-bawah |
| 11 | `pipeline/depth_segmentation.py` | `.py` | 271 | 271 | 0 | Segmentasi depth foreground/background subjek |
| 12 | `pipeline/ffmpeg_utils.py` | `.py` | 237 | 237 | 0 | Wrapper utilitas eksekusi subprocess filter FFmpeg |
| 13 | `pipeline/layout_picker.py` | `.py` | 204 | 204 | 0 | Heuristik pemilihan otomatis layout video terbaik |
| 14 | `pipeline/scene_detection.py` | `.py` | 165 | 165 | 0 | Deteksi transisi pergantian scene/cut |
| 15 | `pipeline/edit_builder.py` | `.py` | 159 | 159 | 0 | Compiler urutan edit timeline dari boundary klip |
| 16 | `pipeline/layout_ranges.py` | `.py` | 155 | 155 | 0 | Manajemen rentang waktu pemotongan segmen layout |
| 17 | `pipeline/__init__.py` | `.py` | 5 | 5 | 0 | Package initializer |

---

### 3.3. Folder `cloud/` (Total: 6.577 baris)
Modul persistensi database cloud, manajemen kuota/metering token, autentikasi multi-tenant, dan otorisasi.

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih | Fungsi Utama |
| :---: | :--- | :---: | :---: | :---: | :---: | :--- |
| 1 | `cloud/billing.py` | `.py` | 719 | 719 | 0 | Integrasi paket langganan Stripe & webhook tier |
| 2 | `cloud/metering.py` | `.py` | 597 | 597 | 0 | Tracking kuota token LLM dan durasi render video |
| 3 | `cloud/videos.py` | `.py` | 476 | 476 | 0 | Manajemen metadata penyimpanan video cloud |
| 4 | `cloud/models.py` | `.py` | 466 | 466 | 0 | Definisi ORM SQLAlchemy untuk entitas database |
| 5 | `cloud/auth.py` | `.py` | 403 | 403 | 0 | Token JWT, guard izin akses, dan middleware |
| 6 | `cloud/persistence.py` | `.py` | 397 | 397 | 0 | Abstraksi repository layer penyimpanan persisten |
| 7 | `cloud/config.py` | `.py` | 358 | 358 | 0 | Konfigurasi environment cloud & kredensial |
| 8 | `cloud/mcp_oauth.py` | `.py` | 358 | 358 | 0 | Protokol OAuth flow untuk klien MCP Server |
| 9 | `cloud/account.py` | `.py` | 349 | 349 | 0 | Manajemen profil, nama, organisasi, dan preferensi akun |
| 10 | `cloud/alerts.py` | `.py` | 331 | 331 | 0 | Notifikasi peringatan sistem, error webhook, dan kuota |
| 11 | `cloud/proxy_ledger.py` | `.py` | 250 | 250 | 0 | Audit ledger penggunaan IP proxy sosial media |
| 12 | `cloud/password_auth.py` | `.py` | 191 | 191 | 0 | Hashing password bcrypt & verifikasi reset password |
| 13 | `cloud/email_policy.py` | `.py` | 176 | 176 | 0 | Filter deteksi domain email sementara (*disposable*) |
| 14 | `cloud/emails.py` | `.py` | 172 | 172 | 0 | Integrasi SMTP / Resend pengiriman email sistem |
| 15 | `cloud/api_keys.py` | `.py` | 168 | 168 | 0 | Pembuatan dan verifikasi token API kustom pengguna |
| 16 | `cloud/disposable_domains.txt` | `.txt` | 166 | 166 | 0 | Daftar blocklist domain email sekali pakai |
| 17 | `cloud/user_routes.py` | `.py` | 143 | 143 | 0 | Endpoint HTTP untuk interaksi portal pengguna |
| 18 | `cloud/digest.py` | `.py` | 138 | 138 | 0 | Generator ringkasan analitik berkala |
| 19 | `cloud/analytics.py` | `.py` | 123 | 123 | 0 | Metrik interaksi dan analitik retensi klip |
| 20 | `cloud/oauth.py` | `.py` | 110 | 110 | 0 | Provider OAuth Google / Github universal |
| 21 | `cloud/storage.py` | `.py` | 105 | 105 | 0 | Adapter upload Cloud Storage S3 / R2 / GCS |
| 22 | `cloud/social_profiles.py` | `.py` | 103 | 103 | 0 | Profil relasi akun sosial media terhubung |
| 23 | `cloud/__init__.py` | `.py` | 101 | 101 | 0 | Package export |
| 24 | `cloud/database.py` | `.py` | 68 | 68 | 0 | Inisialisasi engine SQLAlchemy & connection session pool |
| 25 | `cloud/LICENSE` | `(no ext)` | 66 | 66 | 0 | Berkas lisensi modul cloud |
| 26 | `cloud/managed_keys.py` | `.py` | 25 | 25 | 0 | Vault enkripsi API key pihak ketiga |
| 27 | `cloud/disposable_mx.txt` | `.txt` | 18 | 18 | 0 | Daftar blocklist MX server email sementara |

---

### 3.4. Folder `engine/` (Total: 4.848 baris)
Core processing engine untuk perakitan video, subtitle ASS, transkripsi, dan hook visual.

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih | Fungsi Utama |
| :---: | :--- | :---: | :---: | :---: | :---: | :--- |
| 1 | `engine/saasshorts.py` | `.py` | 1.495 | 1.495 | 0 | Orkestrator alur kerja pembuatan UGC video instan |
| 2 | `engine/subtitles.py` | `.py` | 870 | 870 | 0 | Router perakitan subtitle format Advanced SubStation Alpha |
| 3 | `engine/thumbnail.py` | `.py` | 728 | 728 | 0 | Engine generator snapshot dan overlay judul cover |
| 4 | `engine/hooks.py` | `.py` | 621 | 621 | 0 | Integrasi visual hook, deteksi emoji, dan stiker intro |
| 5 | `engine/editor.py` | `.py` | 507 | 507 | 0 | Timeline video sequencer dan transisi audio-video |
| 6 | `engine/recut.py` | `.py` | 342 | 342 | 0 | Engine pemangkasan dan penyelarasan ulang durasi klip |
| 7 | `engine/translate.py` | `.py` | 285 | 285 | 0 | Penterjemahan multibahasa pada baris subtitle klip |
| 8 | `engine/__init__.py` | `.py` | 0 | 0 | 0 | Package initializer |

---

### 3.5. Folder `services/` (Sebelum: 4.600 baris | Sesudah: 4.601 baris | Selisih: +1)
Service konektor eksternal, worker LLM, cloud uploader, dan automasi media sosial.

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih | Fungsi Utama |
| :---: | :--- | :---: | :---: | :---: | :---: | :--- |
| 1 | `services/gemini_worker.py` | `.py` | 689 | 689 | 0 | Background worker AI Gemini untuk kurasi transcript |
| 2 | `services/social_oauth.py` | `.py` | 663 | 663 | 0 | Autentikasi OAuth2 TikTok, Instagram, YouTube |
| 3 | `services/transcribe_backends.py` | `.py` | 555 | 555 | 0 | Driver speech-to-text (Whisper, Groq, Deepgram) |
| 4 | `services/s3_uploader.py` | `.py` | 478 | 478 | 0 | Multiparts background upload ke AWS S3 kompatibel |
| 5 | `services/social_publishers.py` | `.py` | 427 | 427 | 0 | Eksekutor upload video langsung ke API sosial media |
| 6 | `services/social_scheduler.py` | `.py` | 338 | 338 | 0 | Job scheduler pengiriman video terjadwal |
| 7 | `services/marketing_campaign.py` | `.py` | 332 | 332 | 0 | Generator otomatis copywriting judul & hashtag viral |
| 8 | `services/phrase_story.py` | `.py` | 244 | 244 | 0 | Pengelompokan frase narasi agar subtitle berirama pas |
| 9 | `services/hypit_service.py` | `.py` | 226 | 226 | 0 | Service koneksi Hypit audio processing |
| 10 | `services/llm_backend.py` | `.py` | 217 | **218** | **+1** | Unified router client LLM (OpenAI, Gemini, Ollama) |
| 11 | `services/quality_probe.py` | `.py` | 109 | 109 | 0 | Validasi resolusi, bitrate, dan kelayakan video |
| 12 | `services/security_utils.py` | `.py` | 76 | 76 | 0 | Sanitasi input path file dan pencegahan SSRF |
| 13 | `services/restoring_static.py` | `.py` | 65 | 65 | 0 | Sinkronisasi cache aset statis render |
| 14 | `services/file_hosts.py` | `.py` | 64 | 64 | 0 | Validasi download sumber video eksternal |
| 15 | `services/yt_clients.py` | `.py` | 63 | 63 | 0 | Client ekstraksi metadata video YouTube |
| 16 | `services/log_view.py` | `.py` | 54 | 54 | 0 | Live stream log runtime container ke dashboard |
| 17 | `services/__init__.py` | `.py` | 0 | 0 | 0 | Package initializer |

---

### 3.6. Root Folder `backend/` (Total: 3.870 baris)

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih | Deskripsi |
| :---: | :--- | :---: | :---: | :---: | :---: | :--- |
| 1 | `main.py` | `.py` | 2.504 | 2.504 | 0 | Entry point eksekusi pipeline CLI & orchestration |
| 2 | `README.md` | `.md` | 485 | 485 | 0 | Panduan teknis arsitektur & instalasi backend |
| 3 | `app.py` | `.py` | 424 | 424 | 0 | Aplikasi web FastAPI, registrasi router, dan CORS |
| 4 | `Dockerfile` | `(no ext)` | 133 | 133 | 0 | Definisi container Docker backend FastAPI |
| 5 | `.env.example` | `.example` | 78 | 78 | 0 | Daftar parameter environment template |
| 6 | `.dockerignore` | `(no ext)` | 73 | 73 | 0 | Filter pengecualian direktori saat build Docker |
| 7 | `.gitignore` | `(no ext)` | 48 | 48 | 0 | Pengecualian berkas git tracking lokal |
| 8 | `alembic.ini` | `.ini` | 41 | 41 | 0 | Konfigurasi connection URL migrasi DB |
| 9 | `server.json` | `.json` | 26 | 26 | 0 | Profil server deployment |
| 10 | `LICENSE` | `(no ext)` | 25 | 25 | 0 | Berkas lisensi open-source |
| 11 | `requirements.txt` | `.txt` | 20 | 20 | 0 | Dependensi Python utama backend |
| 12 | `requirements-billing.txt` | `.txt` | 13 | 13 | 0 | Dependensi modul payment & billing |

---

### 3.7. Folder `tests/` (Sebelum: 3.196 baris | Sesudah: 3.197 baris | Selisih: +1)
Pengujian unit, integrasi, dan skrip verifikasi rendering video.

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih |
| :---: | :--- | :---: | :---: | :---: | :---: |
| 1 | `tests/test_dynamic_captions.py` | `.py` | 298 | 298 | 0 |
| 2 | `tests/test_clip_selection.py` | `.py` | 272 | 272 | 0 |
| 3 | `tests/test_watch_hook.py` | `.py` | 248 | **249** | **+1** |
| 4 | `tests/test_full_online_stack.py` | `.py` | 234 | 234 | 0 |
| 5 | `tests/test_side_punch.py` | `.py` | 225 | 225 | 0 |
| 6 | `tests/test_database_persistence.py` | `.py` | 206 | 206 | 0 |
| 7 | `tests/test_neon_scribble.py` | `.py` | 191 | 191 | 0 |
| 8 | `tests/manual/verify_subtitles_anti_collision.py` | `.py` | 165 | 165 | 0 |
| 9 | `tests/test_agent_hook.py` | `.py` | 162 | 162 | 0 |
| 10 | `tests/test_social_scheduler.py` | `.py` | 156 | 156 | 0 |
| 11 | `tests/test_llm_backend.py` | `.py` | 113 | 113 | 0 |
| 12 | `tests/manual/render_clip2_slime_drip.py` | `.py` | 103 | 103 | 0 |
| 13 | `tests/test_social_publishers.py` | `.py` | 101 | 101 | 0 |
| 14 | `tests/test_password_auth.py` | `.py` | 91 | 91 | 0 |
| 15 | `tests/test_tracking_telemetry.py` | `.py` | 84 | 84 | 0 |
| 16 | `tests/test_spatial_layout.py` | `.py` | 70 | 70 | 0 |
| 17 | `tests/manual/verify_hook_yolo.py` | `.py` | 64 | 64 | 0 |
| 18 | `tests/test_social_oauth.py` | `.py` | 55 | 55 | 0 |
| 19 | `tests/test_hypit_service.py` | `.py` | 51 | 51 | 0 |
| 20 | `tests/test_hook_headline.py` | `.py` | 50 | 50 | 0 |
| 21 | `tests/test_depth_segmentation.py` | `.py` | 42 | 42 | 0 |
| 22 | `tests/render_dynamic_demo.py` | `.py` | 40 | 40 | 0 |
| 23 | `tests/manual/verify_aesthetic.py` | `.py` | 37 | 37 | 0 |
| 24 | `tests/manual/verify_hooks.py` | `.py` | 36 | 36 | 0 |
| 25 | `tests/fixtures/clip_boundary_latest.json` | `.json` | 34 | 34 | 0 |
| 26 | `tests/test_studio_cancel.py` | `.py` | 34 | 34 | 0 |
| 27 | `tests/manual/verify_custom_hook.py` | `.py` | 32 | 32 | 0 |
| 28 | `tests/__init__.py` | `.py` | 2 | 2 | 0 |

---

### 3.8. Folder `hooks/` (Total: 1.011 baris)

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih |
| :---: | :--- | :---: | :---: | :---: | :---: |
| 1 | `hooks/watch_hook.py` | `.py` | 480 | 480 | 0 |
| 2 | `hooks/agent_hook.py` | `.py` | 339 | 339 | 0 |
| 3 | `hooks/hook_grounding.py` | `.py` | 185 | 185 | 0 |
| 4 | `hooks/__init__.py` | `.py` | 7 | 7 | 0 |

---

### 3.9. Folder `mcp/` (Total: 906 baris)

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih |
| :---: | :--- | :---: | :---: | :---: | :---: |
| 1 | `mcp/server.py` | `.py` | 641 | 641 | 0 |
| 2 | `mcp/ui.py` | `.py` | 196 | 196 | 0 |
| 3 | `mcp/stdio_proxy.py` | `.py` | 62 | 62 | 0 |
| 4 | `mcp/__init__.py` | `.py` | 7 | 7 | 0 |

---

### 3.10. Folder `core/` (Total: 386 baris)

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih |
| :---: | :--- | :---: | :---: | :---: | :---: |
| 1 | `core/dependencies.py` | `.py` | 230 | 230 | 0 |
| 2 | `core/__init__.py` | `.py` | 75 | 75 | 0 |
| 3 | `core/config.py` | `.py` | 45 | 45 | 0 |
| 4 | `core/state.py` | `.py` | 28 | 28 | 0 |
| 5 | `core/security.py` | `.py` | 8 | 8 | 0 |

---

### 3.11. Folder `cli/` (Total: 296 baris)

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih |
| :---: | :--- | :---: | :---: | :---: | :---: |
| 1 | `cli/shortscraft_cli.py` | `.py` | 234 | 234 | 0 |
| 2 | `cli/README.md` | `.md` | 32 | 32 | 0 |
| 3 | `cli/pyproject.toml` | `.toml` | 30 | 30 | 0 |

---

### 3.12. Folder `schemas/` (Total: 265 baris)

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih |
| :---: | :--- | :---: | :---: | :---: | :---: |
| 1 | `schemas/clips.py` | `.py` | 126 | 126 | 0 |
| 2 | `schemas/subtitles.py` | `.py` | 88 | 88 | 0 |
| 3 | `schemas/__init__.py` | `.py` | 51 | 51 | 0 |

---

### 3.13. Folder `alembic/` (Total: 209 baris)

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih |
| :---: | :--- | :---: | :---: | :---: | :---: |
| 1 | `alembic/versions/001_core_pipeline_and_user_storage.py` | `.py` | 126 | 126 | 0 |
| 2 | `alembic/env.py` | `.py` | 61 | 61 | 0 |
| 3 | `alembic/script.py.mako` | `.mako` | 22 | 22 | 0 |

---

### 3.14. Folder `assets/` (Total: 46 baris)

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih |
| :---: | :--- | :---: | :---: | :---: | :---: |
| 1 | `assets/make_watermark.py` | `.py` | 46 | 46 | 0 |
| 2 | `assets/watermark.png` | `.png` | *0* | *0* | 0 | *Biner (gambar)* |

---

### 3.15. Folder `data/` (Total: 23 baris)

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih |
| :---: | :--- | :---: | :---: | :---: | :---: |
| 1 | `data/social_apps.json` | `.json` | 9 | 9 | 0 |
| 2 | `data/social_pkce.json` | `.json` | 6 | 6 | 0 |
| 3 | `data/social_tokens.json` | `.json` | 5 | 5 | 0 |
| 4 | `data/social_scheduled.json` | `.json` | 3 | 3 | 0 |

---

### 3.16. Folder `fonts/` (Total: 16 baris)

| No | File | Tipe | Baris (Sebelum) | Baris (Sesudah) | Selisih |
| :---: | :--- | :---: | :---: | :---: | :---: |
| 1 | `fonts/shortscraft-fontmap.conf` | `.conf` | 16 | 16 | 0 |
| 2 | `fonts/Anton-Regular.ttf` | `.ttf` | *0* | *0* | 0 | *Biner (font)* |
| 3 | `fonts/NotoSerif-Bold.ttf` | `.ttf` | *0* | *0* | 0 | *Biner (font)* |

