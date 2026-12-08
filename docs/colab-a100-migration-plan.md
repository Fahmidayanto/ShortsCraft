# Rencana Step-by-Step: Pemindahan Pipeline Video ShortsCraft ke Google Colab A100 40GB

> Referensi visual interaktif Before vs After: [`design/colab-migration-flow.html`](../design/colab-migration-flow.html)

---

## 1. Tujuan & Prinsip Arsitektur

Memindahkan seluruh beban komputasi berat ShortsCraft (**Faster-Whisper, TransNetV2, YOLOv8, FFmpeg, dan Remotion Headless Chromium**) dari laptop lokal (**4 CPU Core + Intel HD Graphics 520**) ke **Google Colab A100 (40 GB VRAM, 83.5 GB System RAM, 12 vCPU)** dengan **0 perubahan kode inti**.

### Topologi Hybrid Target

| Komponen | Lokasi | Port / Jalur | Peran |
|---|---|---|---|
| **Frontend Dashboard** | Laptop Lokal | `http://localhost:5173` | UI React + Vite; proxy `/api`, `/videos`, `/thumbnails`, `/gallery`, `/video` via `VITE_PROXY_TARGET` |
| **Cloudflare Quick Tunnel** | Colab -> Laptop | `https://<random>.trycloudflare.com` | Jembatan HTTPS terenkripsi gratis menuju port `8001` Colab tanpa akun/port-forwarding |
| **FastAPI Backend & Pipeline** | Google Colab A100 | `127.0.0.1:8001` | Ingest, Whisper CUDA, LLM Curator, Phase 1 Cut & Reframe |
| **Remotion Render Service** | Google Colab A100 (Co-located) | `127.0.0.1:3100` | Phase 2 Subtitle & Hook 3D; berbagi filesystem lokal `/output` dengan Backend |
| **Output Persistent Storage** | Google Drive (Mounted) | `/content/drive/MyDrive/ShortsCraft_Output` | Menyimpan hasil `subtitled_*.mp4` & `metadata.json` agar aman saat sesi Colab reset |

**Alasan `backend` + `render-service` wajib satu mesin di Colab:**
`backend/pipeline/dynamic_captions.py` memanggil `render-service` lewat HTTP (`RENDER_SERVICE_URL`), tetapi pertukaran file MP4 dilakukan melalui shared filesystem lokal (`/output`) dan `os.replace()`. Menjalankan keduanya di mesin Colab yang sama menjaga kontrak tersebut tetap valid tanpa modifikasi kode.

---

## 2. Profil Konfigurasi Environment (Before vs After)

| Variabel | Before (Laptop 4-Core) | After (Colab A100 40GB) | Alasan Teknis |
|---|---|---|---|
| `WHISPER_DEVICE` | `cpu` | `cuda` | Pindah dari CPU 4-core ke Tensor Core A100 |
| `WHISPER_COMPUTE` | `int8` | `float16` | Presisi & kecepatan optimal pada A100 |
| `ASR_GPU_CONCURRENCY` | `1` | `1` | Cegah tabrakan VRAM jika ada job bersamaan |
| `FFMPEG_ENCODER` | `qsv` | `auto` | **Penting:** A100 tidak punya chip NVENC; `auto` jatuh aman ke `libx264` di 12 Xeon vCPU |
| `SCENE_ENGINE` | `transnetv2` (CPU) | `transnetv2` (CUDA) | Neural scene detection dipercepat penuh oleh GPU A100 |
| `CLIP_PARALLEL_MODE` | `process` | `process` | Paralel multi-proses bebas Python GIL |
| `CLIP_WORKERS` | `2` | `4` | Aman di 12 vCPU + 83.5 GB RAM |
| `CLIP_PROCESS_WORKERS` | `2` | `4` | Memproses 4 klip Phase 1 sekaligus |
| `REMOTION_MAX_CONCURRENT` | `2` | `3` | 3 klip dirender Remotion paralel |
| `REMOTION_CONCURRENCY` | `5` (overload 4 core) | `4` | Total 3x4 = 12 worker, pas dengan 12 vCPU & 83.5 GB RAM |
| `MAX_CONCURRENT_JOBS` | `1` | `2` | Kapasitas RAM/VRAM memadai untuk 2 job |
| `RENDER_SERVICE_URL` | `http://127.0.0.1:3100` | `http://127.0.0.1:3100` | Co-located lokal di dalam runtime Colab |
| `OUTPUT_DIR` | `backend/output` | `/content/drive/MyDrive/ShortsCraft_Output` | Persistensi lintas sesi Colab |

---

## 3. Prasyarat Sebelum Eksekusi

1. **Runtime Colab aktif:** Pilih GPU **A100** (High-RAM 83.5 GB).
2. **Sumber kode ShortsCraft di Colab** (pilih salah satu):
   - **Opsi 1 (Disarankan):** Repository Git (GitHub) — cepat di-`git clone` / `git pull` tanpa upload ulang.
   - **Opsi 2:** Simpan folder/arsip ringan `ShortsCraft` (tanpa `node_modules`, `.venv`, `.git`, `postiz-app`, `output`) di Google Drive lalu salin ke `/content/ShortsCraft`.
3. **API Keys & Secrets (Jangan hardcode di notebook publik):**
   - Simpan `GEMINI_API_KEY` / `GROQ_API_KEY` (dan variabel DB jika `AUTH_ENABLED=true`) di **Colab Secrets** (`google.colab.userdata`) atau file `.env.colab` privat di Google Drive.
4. **Versi Node.js wajib >= 20.11:**
   - `render-service/src/server.ts` memakai `import.meta.dirname` dan `process.loadEnvFile`. Colab default sering masih Node 18/20 lama, sehingga Node.js 20 LTS terbaru harus dipasang di Step 3.

---

## 4. Step-by-Step Setup di Google Colab A100

Rencana ini akan dikemas ke dalam 1 notebook (`ShortsCraft_Colab_A100.ipynb`) dengan urutan 7 cell eksekusi:

### Step 1 — Cek Hardware & Mount Google Drive (Estimasi: 20 detik)
- Jalankan `nvidia-smi`, `nproc`, `free -h`, dan `df -h` untuk memastikan A100 40GB, 12 vCPU, dan 83.5 GB RAM aktif.
- Mount Google Drive ke `/content/drive`.
- Buat folder output permanen:
  ```bash
  mkdir -p /content/drive/MyDrive/ShortsCraft_Output
  ```

### Step 2 — Ambil Source Code & Tautkan Output Drive (Estimasi: 30 detik)
- Clone repo ke `/content/ShortsCraft` (atau ekstrak arsip dari Drive ke `/content/ShortsCraft`).
- Pastikan folder `backend/output` dan `output` di-symlink ke Google Drive agar `backend` dan `render-service` menulis langsung ke lokasi permanen yang sama:
  ```bash
  rm -rf /content/ShortsCraft/backend/output
  ln -s /content/drive/MyDrive/ShortsCraft_Output /content/ShortsCraft/backend/output
  ```
- Salin atau siapkan bobot `yolov8n.pt` di `/content/ShortsCraft/backend/yolov8n.pt` (bisa cache di Google Drive supaya tidak download ulang tiap sesi).

### Step 3 — Install System Runtime: Node.js 20+, FFmpeg, Chromium Libs, Cloudflared (Estimasi: 1-2 menit)
- Install Node.js 20.x terbaru via NodeSource (`node -v` wajib >= `v20.11`).
- Verifikasi `ffmpeg -version` (install `ffmpeg` via `apt` jika belum ada).
- Install shared libraries Linux untuk Headless Chromium Remotion:
  `libnss3`, `libatk1.0-0`, `libatk-bridge2.0-0`, `libcups2`, `libdrm2`, `libxkbcommon0`, `libxcomposite1`, `libxdamage1`, `libxrandr2`, `libgbm1`, `libasound2` (atau `libasound2t64` di Ubuntu 24.04), `libpango-1.0-0`, `libcairo2`.
- Unduh binary `cloudflared-linux-amd64` ke `/usr/local/bin/cloudflared` + `chmod +x`.

### Step 4 — Install Dependensi Python Tanpa Menimpa PyTorch CUDA Colab (Estimasi: 1-2 menit)
- **Aturan kritis:** `backend/requirements.txt` mem-pin `torch==2.11.0` dan `torchvision==0.26.0`. Jangan menimpa PyTorch CUDA bawaan Colab agar driver CUDA A100 tetap cocok dan menghemat ~2 GB unduhan.
- Filter keluar baris `torch` dan `torchvision` lalu install sisanya:
  ```bash
  grep -Ev '^(torch|torchvision)(==|$)' /content/ShortsCraft/backend/requirements.txt > /tmp/req-colab.txt
  pip install -q -r /tmp/req-colab.txt
  ```
- Jika `AUTH_ENABLED=true` atau `BILLING_ENABLED=true`, install juga `/content/ShortsCraft/backend/requirements-billing.txt`.
- Verifikasi CUDA aktif di Python:
  ```python
  import torch, faster_whisper
  assert torch.cuda.is_available(), "CUDA tidak aktif"
  print("GPU:", torch.cuda.get_device_name(0))
  ```

### Step 5 — Install & Build Remotion Renderer (Estimasi: 1-2 menit)
- Install dependensi di dua direktori (`remotion/` dan `render-service/`):
  ```bash
  cd /content/ShortsCraft/remotion && npm ci || npm install
  cd /content/ShortsCraft/render-service && npm ci || npm install
  cd /content/ShortsCraft/render-service && npm run build
  ```
- Pastikan binary Chromium Remotion terunduh:
  ```bash
  cd /content/ShortsCraft/remotion && npx remotion browser ensure
  ```

### Step 6 — Tulis `.env` Khusus Colab A100 (Estimasi: 10 detik)
- Generate `/content/ShortsCraft/backend/.env` menggunakan nilai profil A100 dari Bagian 2 + API key dari Colab Secrets / Drive privat.
- Pastikan variabel penting berikut terisi:
  - `RENDER_SERVICE_URL=http://127.0.0.1:3100`
  - `REMOTION_BUNDLE_PATH=/content/ShortsCraft/remotion`
  - `OUTPUT_DIR=/content/drive/MyDrive/ShortsCraft_Output`
  - `ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173`
  - `YOLO_MODEL_PATH=/content/ShortsCraft/backend/yolov8n.pt`
  - `AUTH_ENABLED=false` (disarankan untuk mode personal/BYOK agar tidak butuh PostgreSQL/MinIO eksternal; set `true` hanya jika DB & S3 memang tersambung).

### Step 7 — Start Services & Buka Cloudflare Tunnel (Estimasi: 20-30 detik)
1. Start **Remotion Render Service** di background (`PORT=3100`, log ke `/tmp/renderer.log`):
   ```bash
   cd /content/ShortsCraft/render-service
   PORT=3100 REMOTION_BUNDLE_PATH=/content/ShortsCraft/remotion OUTPUT_DIR=/content/drive/MyDrive/ShortsCraft_Output node dist/server.js > /tmp/renderer.log 2>&1 &
   ```
   Tunggu hingga `curl -s http://127.0.0.1:3100/health` mengembalikan `{"ok":true}` (saat pertama kali `initBundle()` selesai).
2. Start **FastAPI Backend** di background (`:8001`, log ke `/tmp/backend.log`, **tanpa** flag Windows `SelectorEventLoop`):
   ```bash
   cd /content/ShortsCraft/backend
   PYTHONUNBUFFERED=1 RENDER_SERVICE_URL=http://127.0.0.1:3100 uvicorn app:app --host 0.0.0.0 --port 8001 --proxy-headers > /tmp/backend.log 2>&1 &
   ```
   Tunggu hingga `curl -s http://127.0.0.1:8001/health` mengembalikan `{"status":"ok"}`.
3. Start **Cloudflare Quick Tunnel** (output ke file log agar tidak deadlock pipe):
   ```bash
   cloudflared tunnel --url http://127.0.0.1:8001 --no-autoupdate > /tmp/cloudflared.log 2>&1 &
   ```
   Parse `/tmp/cloudflared.log` dan cetak URL `https://<random>.trycloudflare.com`.

---

## 5. Step-by-Step Koneksi di Laptop Lokal

1. Jalankan script baru `services-start\start_fe_colab.bat` di laptop:
   - Script meminta input paste URL `https://<random>.trycloudflare.com` (tanpa `/` di akhir).
   - Script menyetel `set "VITE_PROXY_TARGET=<url-colab>"` dan menjalankan `npm run dev` di `frontend/`.
2. Buka browser ke `http://localhost:5173`.
3. Karena Vite mem-proxy `/api`, `/videos`, `/thumbnails`, `/gallery`, dan `/video` lewat `VITE_PROXY_TARGET` (sudah built-in di `frontend/vite.config.js`), browser tetap berada pada origin `localhost:5173` dan bebas error CORS.

---

## 6. Checklist Validasi End-to-End (Definition of Done)

- [ ] `curl http://127.0.0.1:3100/health` di Colab -> `{"ok":true}`
- [ ] `curl http://127.0.0.1:8001/health` di Colab -> `{"status":"ok"}`
- [ ] `curl https://<url-colab>.trycloudflare.com/health` dari laptop -> `{"status":"ok"}`
- [ ] Buka `http://localhost:5173` -> UI termuat normal tanpa error console/CORS
- [ ] Uji 1 video pendek (1-3 menit) dengan `CAPTION_PRESET=multi_style`:
  - Log Colab menunjukkan Whisper jalan di `cuda` (`float16`), Phase 1 jalan 4 worker, dan Phase 2 Remotion selesai (`CLIP_READY`).
  - Task Manager laptop menunjukkan CPU tetap rendah (tidak melonjak 90-100%).
  - File `subtitled_*.mp4` muncul di `/content/drive/MyDrive/ShortsCraft_Output/<job_id>/` dan dapat diputar di UI lokal.

---

## 7. Risiko, Batasan Colab, & Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| **A100 tanpa NVENC** | `FFMPEG_ENCODER=nvenc` gagal probe | Gunakan `FFMPEG_ENCODER=auto` (otomatis jatuh ke `libx264` di 12 vCPU) |
| **Runtime Colab putus / idle** | Proses berhenti & `/content` terhapus | Symlink `backend/output` ke Google Drive; cache `yolov8n.pt` & `.env` di Drive |
| **URL `trycloudflare.com` berubah tiap restart** | Frontend lokal dapat 502/timeout | Jalankan ulang `start_fe_colab.bat` dengan URL tunnel baru (~10 detik) |
| **YouTube blokir IP datacenter Google (403/bot check)** | Download URL YouTube gagal di Colab | Gunakan tab **Upload Video** dari laptop atau pasang `cookies.txt` di Colab |
| **Ketidakcocokan versi PyTorch/CUDA** | Whisper/YOLO gagal pakai GPU | Jangan install ulang `torch`/`torchvision` dari `requirements.txt`; pakai bawaan Colab |

---

## 8. Deliverables Eksekusi Berikutnya

Setelah rencana ini disetujui, file yang akan dibuat:
1. `ShortsCraft_Colab_A100.ipynb` — notebook siap pakai berisi Cell 1 sampai Cell 7 di atas.
2. `services-start\start_fe_colab.bat` — launcher frontend laptop dengan prompt URL Cloudflare Tunnel Colab.
