# Plan Optimasi 2: Parallel Cue Renderer di `motion-renderer.ts`

> **Status:** ✅ **Selesai** (implementasi + verifikasi ringan lokal)  
> **Target:** Mengurangi waktu render PNG sequence `bang-motion` saat jumlah cue per klip meningkat (3–6+ cue) dengan merender cue secara paralel dalam 1 instance Chromium.

---

## 1. Masalah Saat Ini

Di `render-service/src/motion-renderer.ts`, fungsi `renderMotionCues()` menjalankan loop `for (const cue of cues)` secara **seri (1 per 1)** pada satu `page`:
- 1 cue berdurasi `4.0s` @ `30fps` = `120` screenshot PNG berurutan.
- Jika AI menghasilkan `5` cue dinamis dalam 1 klip (~`600` frame), render seri di 1 tab memakan waktu ~`5x` lebih lama sebelum masuk tahap FFmpeg compositing.

---

## 2. Desain Perubahan

### A. Worker Pool Tab Paralel (1 Browser, N Tabs)
1. Tetap launch **1 browser instance** (`puppeteer.launch(...)`) per pemanggilan `renderMotionCues()` agar overhead startup Chromium tidak berlipat.
2. Buat worker pool dengan konkurensi terkontrol:
   - Env `MOTION_RENDER_CONCURRENCY` (default `min(cues.length, 3)` atau `2` pada CPU terbatas, `4` di Colab A100/L4).
3. Setiap worker membuka `browser.newPage()` sendiri dengan viewport `1080x1920`, merender HTML cue-nya, melakukan seek `window.OPENER.seek(t)` + screenshot PNG ke direktori `bm-cue-<id>-*` masing-masing, lalu menutup `page.close()` di blok `finally`.

### B. Optimasi Screenshot & Frame Seek
1. Pastikan `page` memakai `client = await page.createCDPSession()` atau `page.screenshot({ type: "png", omitBackground })` secara deterministik; evaluasi jika `Page.captureScreenshot` via CDP (`optimizeForSpeed: true`) aman untuk PNG transparan (`overlay_card`).
2. Pertahankan 2× `requestAnimationFrame` sebelum capture agar paint DOM/GSAP selalu sinkron.

### C. Cleanup & Ordering Deterministik
- Hasil `RenderedCue[]` **wajib dikembalikan sesuai urutan input `cues`** (bukan urutan selesai worker) agar indeks input FFmpeg di `buildOverlayFiltergraph()` tetap deterministik.
- Jika **1 cue gagal** di tengah pool paralel, `Promise.all` menangkap error, membersihkan seluruh `createdDirs` yang sudah dibuat, dan melempar error ke `render-worker.ts` (yang akan fallback lanjut tanpa cue).

---

## 3. File yang Diubah

| File | Perubahan |
| :--- | :--- |
| `render-service/src/motion-renderer.ts` | Ekstrak helper `renderSingleCue(browser, cue, sharedAssets, opts)` + eksekusi bounded parallel pool (`MOTION_RENDER_CONCURRENCY`), jaga urutan output & cleanup `createdDirs`. |
| `render-service/src/motion-templates.test.ts` | Tambah unit test ringan untuk helper konfigurasi konkurensi (mis. `resolveMotionConcurrency(cueCount, envVal)`). |

---

## 4. Validasi Ringan Lokal (Tanpa FFmpeg)

```powershell
# Typecheck + unit test logic saja (mock/helper, tidak menjalankan Puppeteer)
cd render-service
npm run build
npm test

# Smoke: cleanup saat gagal + urutan output pool paralel (butuh Chrome lokal)
$env:PUPPETEER_EXECUTABLE_PATH="C:\Program Files\Google\Chrome\Application\chrome.exe"
node --import tsx ../scratch/motion-cleanup-smoke.ts
```

> **Catatan:** Benchmark kecepatan paralel (`serial vs parallel 4 cues`) dijalankan di **Google Colab**, bukan di perangkat lokal.

---

## 5. Catatan Implementasi

### Konkurensi
`resolveMotionConcurrency(cueCount, envValue?)` di `render-service/src/motion-renderer.ts`:
- Env `MOTION_RENDER_CONCURRENCY` kosong/tidak valid → `min(cueCount, 3)`.
- Env berisi angka positif → nilai itu, di-clamp ke `1..cueCount` (nilai > jumlah cue tidak menambah worker).
- Env `0` atau negatif → kembali ke default (bukan "unlimited"), jadi tidak pernah 0 worker.
- `cueCount <= 0` → `1` (aman untuk pool kosong).

### Worker pool
`runPool<T, R>()`:
- Cursor bersama (`cursor++`) → tiap worker ambil item berikutnya, tidak ada item yang ter-render dua kali.
- `limit` = `min(max(1, limit), items.length)` → pool tidak pernah lebih besar dari jumlah cue.
- Hasil disimpan **per index** (`results[index]`), bukan di urutan penyelesaian → urutan input terjaga.
- Flag `failed` menghentikan pengambilan item baru begitu satu worker gagal; worker yang sedang berjalan tetap selesai (agar `createdDirs`-nya tercatat dan ikut dibersihkan).

### Per-cue
`renderSingleCue(browser, cue, assets, opts, createdDirs)`:
- Tab sendiri per cue (`browser.newPage()`), viewport 1080×1920, `page.close()` di blok `finally` → tab bocor tidak mungkin.
- 2× `requestAnimationFrame` setelah `OPENER.seek(t)` tetap dipertahankan.
- `omitBackground` tetap hanya untuk `overlay_card` (transparansi PNG).
- Folder frames didaftarkan ke `createdDirs` **sebelum** screenshot pertama, jadi folder kosong pun ikut terhapus saat gagal.

### Cleanup
Di `renderMotionCues()`: bila ada satu worker yang `rejected`, seluruh `createdDirs` dihapus (`fs.rmSync` recursive) sebelum error dilempar ke `render-worker.ts`.

Fallback worker **terverifikasi di `render-service/src/render-worker.ts`**: `renderMotionCues()` dibungkus `try/catch`; kalau gagal, `cueOverlays = []` → render klip **tetap selesai tanpa cue** (tidak jadi error job). Folder `/tmp/bm-cue-*` yang sudah terlanjur dibuat ikut dibersihkan di blok `finally` (`framesDir` + `cueFrameDirs`).

---

## 6. Hasil Verifikasi Ringan (Lokal)

| Cek | Perintah | Hasil |
| :--- | :--- | :--- |
| Typecheck | `npm run build` (tsc) | ✅ bersih, exit 0 |
| Unit test render-service | `npm test` | ✅ **18 pass / 0 fail** (17 → 18 setelah +1 test konkurensi) |
| Unit test motion | `node --import tsx --test src/motion-templates.test.ts` | ✅ **16 pass / 0 fail** |
| Regression backend | `pytest tests/test_motion_cues.py -q` | ✅ **21 pass** |
| Smoke paralel + cleanup | `node --import tsx ../scratch/motion-cleanup-smoke.ts` | ✅ **exit 0** |

Bukti smoke (Chrome headless, 3 cue paralel):
```
[motion-renderer] rendering 3 cue(s) with concurrency 3
[motion-renderer] cue cue_third   -> 21 frames      # selesai paling dulu
[motion-renderer] cue cue_second  -> 27 frames
[motion-renderer] cue cue_first   -> 15 frames      # selesai paling akhir
order preserved: true -> cue_first, cue_second, cue_third
```
Selesai berlawanan urutan (third → second → first), **keluaran tetap input order** (first → second → third) → indeks input FFmpeg di `buildOverlayFiltergraph()` deterministik.

Bukti cleanup saat gagal:
```
expected failure: ENOENT ... mkdtemp '...\bm-cue-bad\id-XXXXXX'
failed as expected: true
leftover cue folders: 0
```

> **Belum dijalankan (menuju Google Colab):** benchmark kecepatan `serial vs parallel` (3–6 cue), E2E render klip nyata + komposit FFmpeg 1-pass pada video asli.

---

## 7. Definition of Done

- [x] `renderMotionCues()` mendukung `MOTION_RENDER_CONCURRENCY` dan mengembalikan array sesuai urutan index awal.
- [x] Error pada salah satu worker langsung membersihkan seluruh folder temp cue.
- [x] `npm run build` dan `npm test` di `render-service` lulus bersih.
- [x] Verifikasi lokal ringan: tsc bersih, 18/18 test pass, regression backend 21 pass, smoke cleanup + urutan input exit 0.
- [ ] Benchmark paralel & E2E render klip nyata (ditunda ke Google Colab — `ffmpeg` tidak ada di PATH lokal, Docker daemon tidak aktif).
