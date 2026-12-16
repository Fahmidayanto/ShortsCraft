# Plan Optimasi 12: Illustrated Motion Scenes (Mode 2 Visual Director + Upgraded `custom_html`)

> **Status:** Planned  
> **Referensi Skill:** `bang-motion` (anti-PPT, 5 gaya ilustrasi: *sketsa*, *kartun*, *panggung*, *jurnalisme*, *katalog*), `cinematic-camera`, `animated-infographic`, `talking-head-b-roll`  
> **Target:** Mengubah motion graphics ShortsCraft dari kartu/kotak UI statis menjadi **ilustrasi SVG + GSAP yang benar-benar bercerita** sesuai metafora ucapan pembicara (mis. *flywheel* roda gerigi berputar, *spiral down* pegas jatuh, *lepas jaket perusahaan*), tetap deterministik dan bebas tabrakan subtitle.

---

## 1. Masalah Saat Ini

1. **Template Kartu Terasa Seperti Slide / UI:**
   - Ke-16 template di `render-service/src/motion-templates.ts` memakai struktur kartu teks + ikon 24×24. Untuk momen metafora atau cerita visual, hasilnya tetap terasa kaku seperti slide presentasi.
2. **Jalur `custom_html` (OPT5) Masih Mati Default & Budget Terlalu Sempit:**
   - `ALLOW_CUSTOM_MOTION_HTML` default-nya `0` (nonaktif) di `render-service` dan belum diteruskan di `ShortsCraft_Colab_A100.ipynb` Cell 7.
   - Budget `MOTION_CUSTOM_HTML_MAX` di `backend/hooks/agent_hook.py` dan `render-service/src/motion-templates.ts` masih `html: 12 KB`, `css: 8 KB`, `js: 8 KB` — terlalu sempit untuk ilustrasi SVG multi-objek yang kaya.
   - Di `motion-renderer.ts`, whitelist request `custom_html` masih mengizinkan `file:` (sebaiknya hanya `data:` dan `about:`).
3. **Belum Ada Kontrak Zona Aman & Anti-PPT Khusus Adegan Ilustrasi:**
   - Adegan ilustrasi `custom_html` perlu pembungkus zona aman atas (`0%–68%` tinggi layar) agar tidak bertabrakan dengan band subtitle bawah (`70%–84%`, OPT11) dan mematuhi larangan struktural `bang-motion` (satu dunia/kamera, maksimal 2 tingkat teks, 3–5 objek SVG bergerak).

---

## 2. Desain Perubahan

### A. Aktifkan & Perluas Kapasitas `custom_html` untuk Ilustrasi SVG
1. **Budget Ukuran Ilustrasi (Backend & Renderer Sinkron):**
   - `html`: `32 * 1024` (32 KB — cukup untuk 1 adegan SVG ilustrasi kaya dengan 5–12 path/grup).
   - `css`: `12 * 1024` (12 KB).
   - `js`: `12 * 1024` (12 KB).
2. **Feature Flag Default & Env Colab:**
   - Di `ShortsCraft_Colab_A100.ipynb` (Cell 7) dan `Untitled2.ipynb`, teruskan `ALLOW_CUSTOM_MOTION_HTML="1"` ke proses `render-service` agar Mode 2 langsung bisa merender adegan ilustrasi.
   - Di `render-service/src/motion-templates.ts`, `customHtmlEnabled()` tetap menghormati `ALLOW_CUSTOM_MOTION_HTML` (`"1"`/`"true"`).
3. **Perketat Sandbox Offline (`motion-renderer.ts`):**
   - Hapus `url.startsWith("file:")` pada request interceptor `custom_html`; hanya izinkan `data:` dan `about:`.
   - Pertahankan blokir statis terhadap `<script`, `<iframe`, `<object`, `<embed`, `<link`, `fetch(`, `XMLHttpRequest`, `WebSocket`, `import(`, `document.cookie`, `localStorage`, `http://`, `https://`.
4. **Dukungan Penuh SVG & Zona Aman Subtitle di Shell `buildCustomMotionHtml()`:**
   - Sediakan helper class CSS bawaan di shell `custom_html`:
     - `.illus-stage` (`position: absolute; left: 0; right: 0; top: 0; height: 68%; overflow: hidden;`) sebagai area ilustrasi aman di atas band subtitle (`70%–84%`).
     - `.illus-world` & `.illus-cam` (`transform-origin: 50% 50%`) agar `js` kustom cukup menggerakkan kamera + elemen SVG pada timeline GSAP `tl` yang sudah diikat ke `window.OPENER.seek(t)`.
   - Sediakan variabel warna surface (`--surface`, `--ink`, `--ink-dim`, `--accent`, `--line`, `--panel`, `--paper`) dari `theme` (`warm_light`, `clean_dark`, `light_grid`, `dark_grid`) agar ilustrasi konsisten dengan gaya editorial anti-neon.

### B. Peran Baru Mode 2: *Visual Director* (Ilustrasi-First)
Saat `watch_hook.py --agent` mengirim transkrip ke AI Agent (Mode 2):
1. **Identifikasi Momen Metafora / Cerita Utama** (1–3 momen per klip 60–90s):
   - Contoh: *spiral down*, *flywheel/roda gerigi*, *lepas jaket perusahaan*, *domino effect*, *gunung es*, *timbangan risiko vs hasil*.
   - Untuk momen ini, AI Agent membuat cue `template: "custom_html"` dengan **ilustrasi SVG + timeline GSAP `tl`** (3–5 objek SVG yang bergerak bertahap, kamera pan/zoom menyusuri satu dunia, maksimal 2 tingkat teks).
2. **Pilih 1 Gaya Visual `bang-motion` per Klip** (tidak dicampur-campur):
   - *Sketsa / Ink Editorial* (`warm_light`, garis tinta `#17170F` + aksen `#B24A2E`, `stroke-dashoffset` draw-on).
   - *Jurnalisme / Kertas* (`light_grid`, potongan kertas + stempel + penanda).
   - *Kartun Geometri Bersih* (`clean_dark` / `warm_light`, bentuk vektor tegas dengan gerak elastis terkendali).
3. **Gabungkan dengan Template Ringan untuk Momen Pendukung:**
   - Gunakan `speaker_strap` / `lower_third` / `mini_callout` (`overlay_card`) untuk momen cepat agar pembicara tetap dominan dan klip bernapas.
4. **Sinkronisasi Otomatis:**
   - Semua cue `custom_html` tetap membawa `anchor_phrase` agar `snap_motion_cues_to_transcript()` mengunci detik kemunculan ke kata yang diucapkan, dan OPT11 otomatis menahan subtitle di band bawah (`70%–84%`).

### C. File Preview Referensi
- Preview lokal 9:16 tersedia di `docs/previews/bang_motion_illustrated_preview_9x16.html` (dapat dibuka langsung di browser tanpa server, memakai GSAP & font lokal di `render-service/`).

---

## 3. File yang Akan Diubah

| File | Perubahan |
| :--- | :--- |
| `backend/hooks/agent_hook.py` | Naikkan `MOTION_CUSTOM_HTML_MAX` ke `html: 32KB, css: 12KB, js: 12KB`, pastikan validasi aman tetap utuh untuk SVG `<svg>/<path>/<g>/<defs>`. |
| `render-service/src/motion-templates.ts` | Sinkronkan `CUSTOM_HTML_MAX` ke `32KB/12KB/12KB`, tambahkan helper layout `.illus-stage`/`.illus-world`/`.illus-cam` (band atas `0%–68%`) di `buildCustomMotionHtml()`. |
| `render-service/src/motion-renderer.ts` | Perketat request interceptor `custom_html`: hanya `data:` dan `about:` (hapus `file:`). |
| `ShortsCraft_Colab_A100.ipynb` | Teruskan `ALLOW_CUSTOM_MOTION_HTML: "1"` di Cell 7 saat menyalakan `render-service`. |
| `backend/tests/test_motion_cues.py` | Tambah unit test ringan: payload SVG ilustrasi `> 12KB` dan `<= 32KB` lolos, `> 32KB` terpotong/tertolak, payload berbahaya (`<script`, `fetch(`) tetap ditolak. |
| `render-service/src/motion-templates.test.ts` | Tambah unit test ringan: `buildCustomMotionHtml()` memuat `.illus-stage`, menerima `<svg><path .../></svg>`, dan tetap mengekspos `window.OPENER.seek`. |

---

## 4. Validasi Ringan Lokal (Tanpa Chromium / FFmpeg)

Hanya unit test & typecheck cepat (< 5 detik); **tidak menjalankan render video/Chromium di laptop lokal**:

```powershell
# 1. Backend sanitizer & SVG budget tests (< 1 detik)
python -m pytest backend/tests/test_motion_cues.py -v

# 2. Render-service typecheck & shell unit tests (< 3 detik)
cd render-service
npm run build
node --import tsx --test src/motion-templates.test.ts
```

> **Testing Berat / Render Visual:** Dilakukan manual oleh user di **Google Colab GPU** setelah pull & rebuild `render-service`, atau preview manual langsung di browser melalui `docs/previews/bang_motion_illustrated_preview_9x16.html`.

---

## 5. Definition of Done

- [ ] `MOTION_CUSTOM_HTML_MAX` (Python) dan `CUSTOM_HTML_MAX` (TypeScript) sinkron di `32KB / 12KB / 12KB`.
- [ ] Request interceptor `custom_html` hanya mengizinkan `data:` dan `about:`.
- [ ] `buildCustomMotionHtml()` menyediakan `.illus-stage` (`height: 68%`) sehingga ilustrasi selalu aman di atas zona subtitle OPT11 (`70%–84%`).
- [ ] `ShortsCraft_Colab_A100.ipynb` Cell 7 menyalakan `ALLOW_CUSTOM_MOTION_HTML=1`.
- [ ] Seluruh unit test ringan lokal (`pytest` & `motion-templates.test.ts`) lulus tanpa error.
- [ ] Preview HTML ilustrasi (`docs/previews/bang_motion_illustrated_preview_9x16.html`) berjalan mulus di browser.
