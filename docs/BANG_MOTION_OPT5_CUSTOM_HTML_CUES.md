# Plan Optimasi 5: Custom HTML Cue (Tahap 4 — Mode 2 Fleksibel)

> **Status:** ✅ **Selesai** (implementasi + verifikasi ringan lokal + smoke render)  
> **Target:** Mengizinkan Antigravity (Mode 2) mengirim snippet HTML/CSS/GSAP kustom per-cue untuk momen spesial yang tidak tercover oleh template standar, tetap aman dan deterministik.

---

## 1. Masalah Saat Ini

Semua cue saat ini harus memakai salah satu template statis di `motion-templates.ts`. Untuk konten unik (misalnya simulasi kalkulator sederhana, grafik mini spesifik topik, atau layout tipografi editorial khusus), template standar terasa kaku.

---

## 2. Desain Perubahan

### A. Tipe Cue `custom_html` dengan Kontrak Ketat
1. Tambah template ID `custom_html` pada `MOTION_TEMPLATES` (`agent_hook.py`) dan `MOTION_TEMPLATE_IDS` (`motion-templates.ts`).
2. Field di `data`:
   - `html`: markup HTML fragmen (`<= 12 KB`)
   - `css`: stylesheet terisolasi (`<= 8 KB`)
   - `js`: fungsi animasi GSAP yang mendaftarkan timeline ke `tl` (`<= 8 KB`)
3. **Wrapper & Kontrak Deterministik:**
   - `render-service` membungkus fragmen ke shell `1080x1920` yang sama (memuat GSAP lokal + 5 font `.woff2` lokal + `window.OPENER = { ready: true, seek(t) { tl.pause(t); } }`).

### B. Security & Network Sandbox Guardrails
Karena HTML/JS dijalankan di headless Chromium:
1. **Blokir Network Request:** Di `motion-renderer.ts`, aktifkan `page.setRequestInterception(true)` dan **abort** semua request eksternal (`http://`, `https://`, `ws://`) untuk cue `custom_html` (hanya izinkan `data:` / `about:blank`).
2. **Sanitizer Statis:** Tolak cue `custom_html` jika mengandung pola berbahaya/non-deterministik:
   - `<script src=`, `fetch(`, `XMLHttpRequest`, `WebSocket`, `import(`, `localStorage`, `document.cookie`.
3. **Feature Flag:** Aktifkan hanya jika `ALLOW_CUSTOM_MOTION_HTML=1` di `render-service` (default `0` sampai teruji stabil).

---

## 3. File yang Diubah

| File | Perubahan |
| :--- | :--- |
| `backend/hooks/agent_hook.py` | Izinkan `custom_html` di `MOTION_TEMPLATES`, naikkan batas panjang khusus key `html`/`css`/`js` di `_motion_data()`, dan screening payload berbahaya sebelum cue disimpan. |
| `render-service/src/motion-templates.ts` | `validateCustomCuePayload()` (ukuran + blokir network/script/non-determinisme), `buildCustomMotionHtml()`, flag `ALLOW_CUSTOM_MOTION_HTML`. |
| `render-service/src/motion-renderer.ts` | `setRequestInterception(true)` offline-only saat merender `custom_html`; cue tak valid dilewati, cue lain tetap jalan. |
| `render-service/src/motion-templates.test.ts` | Unit test penolakan payload berbahaya (`<script src>`, `fetch(`, `setTimeout(`, ukuran over-limit) + validasi shell `window.OPENER`. |
| `backend/tests/test_motion_cues.py` | Unit test sanitasi field `custom_html` di Python. |
| `scratch/motion-custom-smoke.ts` *(baru)* | Harness ringan: 1 cue custom + 1 cue hostil + 1 cue biasa lewat renderer asli. |

---

## 4. Validasi Ringan Lokal (Tanpa FFmpeg)

```powershell
# 1. Backend sanitizer tests (< 1 detik)
pytest backend/tests/test_motion_cues.py -v

# 2. Render-service security sanitizer & shell builder tests (< 3 detik)
cd render-service
npm run build
npm test

# 3. Smoke jalur custom (Chrome headless, ~15 detik)
$env:PUPPETEER_EXECUTABLE_PATH="C:\Program Files\Google\Chrome\Application\chrome.exe"
$env:ALLOW_CUSTOM_MOTION_HTML="1"
node --import tsx ../scratch/motion-custom-smoke.ts
```

> **Catatan:** Render penuh + komposit `custom_html` di atas video asli dilakukan di **Colab** dengan `ALLOW_CUSTOM_MOTION_HTML=1`.

---

## 5. Catatan Implementasi

### A. Kontrak `custom_html`

Field di `data`:

| Key | Batas | Isi |
| :--- | :--- | :--- |
| `html` | 12 KB | Fragmen markup (ditempel apa adanya ke dalam `.custom`) |
| `css` | 8 KB | Stylesheet (diletakkan **setelah** `BASE_CSS`, jadi bisa override theme) |
| `js` | 8 KB | Snippet animasi; dijalankan **setelah** `var tl = gsap.timeline({paused:true})` dibuat, jadi mendaftarkan tween ke `tl` |

Shell yang dipakai persis sama dengan template standar: stage 1080×1920, GSAP lokal, 5 font woff2 lokal, surface theme, **dan rig kamera** (focus-in → pull-back) → custom cue ikut transisi mulus.

Kontrak seek identik: `window.OPENER = { ready: true, DURATION, tl, seek(t) }` + `tl.pause(0)`.

### B. Dua Lapis Screening

**Lapis 1 — backend (`agent_hook.py`)**, saat cue masuk ke metadata job:
- Panjang dibatasi per key (`html` 12 KB, `css`/`js` 8 KB); template lain tetap memakai batas 240 char.
- Payload yang memuat pola berbahaya **dibuang** → payload hostil tidak pernah tersimpan di job metadata.

**Lapis 2 — render service (`motion-templates.ts`)**, tepat sebelum halaman dibuat:
- `validateCustomCuePayload()`: cek ukuran (UTF-8), cek tipe field, cek pola.
- `buildCustomMotionHtml()` **fail-closed**: payload tak lolos → `throw`, tidak pernah jadi halaman.

Pola yang diblokir (kedua lapis): `<script`, `<iframe|object|embed|link|base|meta>`, `fetch(`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `import(`, `eval(`, `new Function`, `document.write`, `document.cookie`, `localStorage`, `sessionStorage`, `indexedDB`, `postMessage`, `window.open`, `location.href|assign|replace`, `setTimeout(`, `setInterval(`, `requestAnimationFrame`, `Math.random`, `Date.now`, `performance.now`.

Pola non-determinisme (`setTimeout`, `Math.random`, `Date.now`, …) ikut diblokir karena tujuannya render yang **deterministik**: cue yang bergantung pada jam dinding akan menghasilkan frame berbeda tiap render.

> Regex di TypeScript lebih ketat (toleran spasi, mis. `fetch (`), Python memakai substring. Perbedaan ini aman: lapisan TS adalah titik eksekusi, jadi payload yang lolos Python tetap ditolak di sana.

### C. Sandbox Jaringan

Di `motion-renderer.ts`, cue `custom_html` membuka tab dengan `page.setRequestInterception(true)`: hanya `data:` dan `about:` yang di-`continue()`, sisanya di-`abort("blockedbyclient")`. Karena GSAP & font sudah inline (base64), render tetap 100% offline tanpa satu pun request keluar.

`file:` **tidak** diizinkan: tanpa itu, sebuah custom cue bisa membaca path lokal lewat `file://` dan smuggle isi disk ke dalam render.

### D. Feature Flag & Fail-Safe

- `ALLOW_CUSTOM_MOTION_HTML=1` (default **mati**). Saat mati, `sanitizeMotionCues()` di render service langsung membuang cue `custom_html` → cue tidak pernah sampai ke browser.
- Cue `custom_html` yang lolos screening tapi gagal render → error cue, **cue lain dalam batch yang sama tetap dirender** (pool menyimpan hasil per index, cue yang di-skip dibuang dari daftar).

---

## 6. Hasil Verifikasi (Lokal)

| Cek | Perintah | Hasil |
| :--- | :--- | :--- |
| Typecheck | `npm run build` (tsc) | ✅ bersih, exit 0 |
| Unit test render-service | `npm test` | ✅ **28 pass / 0 fail** (25 → 28: +3 custom cue) |
| Unit test motion | `node --import tsx --test src/motion-templates.test.ts` | ✅ **26 pass / 0 fail** |
| Unit test backend | `pytest tests/test_motion_cues.py -q` | ✅ **39 pass** (34 → 39: +5 custom cue) |
| Regression backend | `pytest tests/test_motion_cues.py tests/test_watch_hook.py tests/test_agent_hook.py tests/test_agent_hook_bridge.py tests/test_phase_rerun.py -q` | ✅ **60 pass**, 1 fail = `test_agent_hook.py::test_publish_and_override` (pre-existing, sudah terbukti `git stash`) |
| Smoke renderer asli | `node --import tsx ../scratch/motion-custom-smoke.ts` | ✅ exit 0 |

Bukti smoke (3 cue: custom valid + custom hostil + template biasa):
```
[motion-renderer] cue custom_bad rejected: payload matches \bfetch\s*\(
[motion-renderer] cue standard (stat_compare/cutaway) -> 30 frames
[motion-renderer] cue custom_ok (custom_html/cutaway) -> 30 frames
rendered cues: custom_ok, standard
hostile cue skipped: true
standard cue survived: true
```
Tiga hal dibuktikan sekaligus: (1) **request interception tidak menggantung render** (custom cue tetap 30 frame), (2) cue hostil dilewati tanpa menjatuhkan cue lain, (3) urutan output tetap benar.

Frame custom cue juga diperiksa visual: HTML/CSS/GSAP milik cue berjalan, surface theme + font lokal tampil ✓ (`scratch/stills/custom_html_cue.png`).

> **Belum dijalankan (menuju Google Colab):** komposit FFmpeg 1-pass dengan custom cue di atas video asli, dan review `?debug=1` untuk cue custom yang panjang.

---

## 7. Definition of Done

- [x] `custom_html` menolak payload dengan tag eksternal, network call, atau ukuran berlebih di unit test.
- [x] Wrapper tetap mengekspos `window.OPENER.seek(t)` dan berjalan 100% offline.
- [x] Feature flag `ALLOW_CUSTOM_MOTION_HTML` tersedia sebagai pengaman.
- [x] Seluruh unit test ringan lokal lulus (TS 28 pass, Python 39 pass).
- [x] Smoke lewat renderer asli: interception aman, cue hostil dilewati, cue lain tetap aman.
- [ ] Komposit FFmpeg + review visual custom cue di atas video nyata (ditunda ke Google Colab).
