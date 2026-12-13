# Plan Optimasi 6: Optimasi Remotion Render Worker & Konsolidasi Phase 5

> **Status:** In Progress (Tahap A selesai 2026-06-24; Tahap B menunggu keputusan)  
> **Target:** Menghilangkan overhead ganda pada `render-service` (spawn FFmpeg NVENC sia-sia, mismatch preset `X264_PRESET`, dan dual-browser pass antara Remotion dan Puppeteer `bang-motion`).

---

## 1. Masalah Saat Ini (Hasil Audit `render-service/src/render-worker.ts`)

1. **Coba `h264_nvenc` Berulang di GPU Non-NVENC (A100):**
   - `compositePngOverlayWithFfmpeg()` di `render-service/src/render-worker.ts` selalu mengeksekusi FFmpeg dengan `-c:v h264_nvenc` terlebih dahulu di setiap klip, gagal, lalu fallback ke `libx264`. Pada A100 (yang tidak memiliki NVENC), ini membuang 1× spawn FFmpeg per klip.
2. **`libx264` Preset Hardcoded `"ultrafast"`:**
   - Baris fallback `x264Args` memakai `-preset ultrafast` secara statis, tidak membaca `process.env.X264_PRESET` (`superfast`) seperti di Phase 4.
3. **Dual-Browser Pass di Phase 5:**
   - Saat sebuah klip memiliki `motion_cues`, `render-worker.ts` membuka **Remotion Chromium** (`renderFrames()`) untuk subtitle PNG, lalu membuka **Puppeteer Chromium kedua** (`renderMotionCues()`) untuk merender HTML/GSAP `bang-motion`, sebelum digabung FFmpeg. Ini menggandakan startup overhead dan disk I/O PNG.

---

## 2. Desain Perubahan

### Tahap A — Quick Wins FFmpeg Encoder & Env Consistency (Risiko Rendah) ✅
1. **Deteksi / Hormati `FFMPEG_HWACCEL` & Cache Hasil Probe:**
   - Jika `process.env.FFMPEG_HWACCEL === "none"`, langsung lewati `h264_nvenc` dan pakai `libx264`.
   - Jika `auto`/tidak diset, lakukan probe 1× (atau cache kegagalan pertama di variabel modul `nvencAvailable = false`) sehingga klip ke-2 dst. tidak mengulang kegagalan NVENC.
2. **Baca `X264_PRESET` dari Environment:**
   - Gunakan `process.env.X264_PRESET || "superfast"` pada `x264Args` di `compositePngOverlayWithFfmpeg()` agar selaras dengan profil `A100_80GB_TURBO` di `ShortsCraft_Colab_A100.ipynb`.

**Implementasi (selesai 2026-06-24):**

| Item | Detail |
| :--- | :--- |
| Modul baru | `render-service/src/ffmpeg-encoder.ts` berisi `resolveFfmpegEncoderConfig(env)`, `shouldTryNvenc(env)`, `noteNvencFailure()`, `resetNvencAvailability()` |
| Alasan modul terpisah | `render-worker.ts` mengimpor `server.ts` yang memanggil `app.listen()` saat module dimuat, jadi unit test tidak boleh menarik rantai itu. Helper dipisah agar bisa diuji tanpa menyalakan server render. |
| `FFMPEG_HWACCEL` | `none` → NVENC dilewati, langsung `libx264`. Nilai lain (`cuda`, `auto`, kosong) → NVENC dicoba 1×; kegagalan dicatat di cache modul sehingga klip berikutnya tidak mengulang spawn gagal. |
| `FFMPEG_NVENC_PRESET` | Validasi `/^p[1-7]$/`, default `p3`. |
| `X264_PRESET` | Whitelist preset x264 (default `superfast`), dipakai untuk fallback `libx264` **dan** untuk `x264Preset` Remotion pada jalur `renderMedia()`. Nilai tidak dikenal diabaikan, bukan diteruskan ke FFmpeg. |
| Notebook Colab | `renderer_env` kini meneruskan `FFMPEG_HWACCEL` dan `X264_PRESET`. Profil `CPU_FALLBACK` dapat `X264_PRESET=ultrafast` agar tier CPU tidak melambat (default global `superfast`). |
| Unit test | 3 test baru di `render-service/src/motion-templates.test.ts` (hanya logika env, tanpa spawn `ffmpeg`). |

### Tahap B — Konsolidasi `bang-motion` ke Remotion `<Sequence>` (Opsional / Jangka Menengah)
1. **Satu Browser Pass:**
   - Pindahkan template standar (`stat_compare`, `checklist_steps`, `kinetic_punch`, `quote_callout`, dll.) menjadi komponen React Remotion yang dirender bersama overlay subtitle dalam 1× `renderFrames()` via `<Sequence from={startFrame} durationInFrames={durFrames}>`.
   - Gunakan animasi deterministik `spring()` / `interpolate()` (mengikuti `remotion-markup` & `remotion-best-practices`) dan font `@remotion/google-fonts` atau `@font-face` lokal.
2. **Layering Z-Index di Remotion:**
   - Layer bawah (`zIndex: 1`): slot motion cues (`cutaway` atau `overlay_card`).
   - Layer atas (`zIndex: 10`): komponen subtitle (`<PresetPhrase>`) sehingga caption tetap terbaca di atas motion card tanpa perlu input stream terpisah `[2:v]..[k:v]` di FFmpeg.
3. **Pertahankan Puppeteer Renderer Khusus `custom_html`:**
   - Jika Plan 5 (`custom_html`) aktif, hanya `custom_html` yang memakai `motion-renderer.ts`, sedangkan template standar tetap lewat Remotion single-pass.

---

## 3. File yang Akan Diubah

| File | Tahap | Perubahan |
| :--- | :---: | :--- |
| `render-service/src/ffmpeg-encoder.ts` | A | **Baru.** Helper murni: `resolveFfmpegEncoderConfig(env)`, `shouldTryNvenc(env)` (hormat `FFMPEG_HWACCEL` + cache kegagalan NVENC), `noteNvencFailure()`, `resetNvencAvailability()`. |
| `render-service/src/render-worker.ts` | A | Pakai helper encoder: `compositePngOverlayWithFfmpeg()` melewati NVENC saat `FFMPEG_HWACCEL=none` dan memakai `X264_PRESET` untuk fallback `libx264`; `renderMedia()` memakai preset yang sama. |
| `render-service/src/motion-templates.test.ts` | A | Tambah unit test ringan untuk `resolveFfmpegEncoderConfig(env)` (tanpa memanggil binary `ffmpeg`). |
| `remotion/src/compositions/` | B | Tambah komponen `<MotionCueLayer>` berbasis `<Sequence>` + `interpolate()`/`spring()`. |
| `remotion/src/Root.tsx` | B | Teruskan props `motionCues` ke komposisi overlay agar dirender dalam 1× `renderFrames()`. |
| `ShortsCraft_Colab_A100.ipynb` | A | Pastikan `FFMPEG_HWACCEL` dan `X264_PRESET` diteruskan ke env `render-service` (Cell 7). |

---

## 4. Validasi Ringan Lokal (Tanpa Chromium / FFmpeg)

```powershell
# Typecheck + unit test helper encoder & metadata (< 3 detik, tanpa spawn Chromium/FFmpeg)
cd render-service
npm run build
npm test
```

> **Catatan:** Jangan jalankan `renderFrames()` atau FFmpeg encode di perangkat lokal. Pengujian end-to-end Phase 5 dilakukan di **Google Colab GPU**.

---

## 5. Definition of Done

- [x] **Tahap A:** Di host `FFMPEG_HWACCEL=none`, `compositePngOverlayWithFfmpeg()` langsung memakai `libx264` dengan `X264_PRESET` tanpa mencoba `h264_nvenc` terlebih dahulu.
- [x] **Tahap A:** `npm run build` dan `npm test` di `render-service` lulus bersih (31 pass, 0 fail).
- [ ] **Tahap B (jika dieksekusi):** Template standar `bang-motion` dirender dalam 1× pass `renderFrames()` bersama subtitle, menurunkan jumlah spawn Chromium di Phase 5.

> **Tahap B belum dieksekusi.** Porting 9 template GSAP + 4 surface theme + rig kamera ke komponen React Remotion hanya bisa diverifikasi lewat E2E di Colab (`renderFrames()` tidak dijalankan lokal), dan akan menggantikan renderer deterministik yang saat ini sudah lolos 29 unit test. Butuh keputusan eksplisit sebelum dikerjakan.
