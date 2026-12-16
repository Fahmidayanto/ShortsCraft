# BANG MOTION OPT14 — Custom HTML JS Isolation, Silent-Drop Telemetry & Re-run Override Sync

> **Status:** Planned (Siap Eksekusi)  
> **Scope:** `render-service/src/motion-templates.ts`, `render-service/src/motion-renderer.ts`, `backend/hooks/agent_hook.py`, `backend/main.py`, `docs/BANG_MOTION_OPT13_ILLUSTRATION_ONLY_STYLES.md`  
> **Tujuan:** Menghilangkan 4 penyebab utama ilustrasi `custom_html` hilang secara diam-diam di produksi (Colab Mode 2 & Re-run Phase 5).

---

## 1. Akar Masalah yang Ditemukan di Produksi

| # | Gejala di Produksi | Akar Masalah Terverifikasi | Lokasi Kode |
|---|---|---|---|
| **1** | Job `02e104c5` masuk `89%` (motion renderer jalan), tetapi video final keluar **tanpa ilustrasi** dan tanpa pesan error JS yang jelas | `buildCustomMotionHtml()` menyisipkan `${js}` ke blok `<script>` yang sama dengan `var tl = gsap.timeline({paused:true});`. Jika `data.js` menulis `const tl = ...` atau `let tl = ...`, Chromium langsung melempar `SyntaxError: Identifier 'tl' has already been declared`, membatalkan seluruh `<script>` sehingga `window.OPENER` tidak pernah dibuat. | [motion-templates.ts](file:///d:/Project/Project%20Shortscraft/render-service/src/motion-templates.ts#L1882-L1899) |
| **2** | 1 cue `custom_html` error membunuh semua cue lain di klip yang sama dan hang 20 detik tanpa pesan error Chromium | `renderSingleCue()` tidak memasang `page.on("pageerror", ...)` sehingga error JS Chromium tidak pernah muncul di log, dan `runPool()` menyetel `failed = true` pada reject pertama sehingga cue lain ikut gugur. | [motion-renderer.ts](file:///d:/Project/Project%20Shortscraft/render-service/src/motion-renderer.ts#L160-L223) |
| **3** | Job `43a5270d` & `9452e085` lolos submit tetapi tersimpan `motion_cues: []` tanpa peringatan di terminal | `sanitize_motion_cues()` melakukan `continue` diam-diam saat field salah (mis. `template_id` bukan `template`, `data` kosong, atau tertolak `MOTION_ILLUSTRATION_ONLY`) tanpa log ringkasan cue yang dibuang. | [agent_hook.py](file:///d:/Project/Project%20Shortscraft/backend/hooks/agent_hook.py#L431-L485) |
| **4** | Setelah re-submit perbaikan ke `agent_clips_override.json`, klik **Re-run Phase 5 (Remotion Subs)** masih merender cue lama | `_load_existing_clips_data()` selalu mengembalikan `*_metadata.json` lebih dulu dan mengabaikan `agent_clips_override.json` meskipun `mtime` override lebih baru. | [main.py](file:///d:/Project/Project%20Shortscraft/backend/main.py#L1673-L1700) |

---

## 2. Rencana Perbaikan Teknis (4 Modul)

### Bagian A — Isolasi Scope `custom_html` JS & Perlindungan `window.OPENER` (`render-service/src/motion-templates.ts`)

1. **Pisahkan registrasi `window.OPENER` dari eksekusi `${js}`:**
   - Pada `buildCustomMotionHtml()` ([motion-templates.ts](file:///d:/Project/Project%20Shortscraft/render-service/src/motion-templates.ts#L1881-L1899)):
     - Buat `<script>` pertama khusus untuk `DURATION`, `var tl = gsap.timeline({paused:true});`, animasi `.rig` enter/exit, dan registrasi `window.OPENER`.
     - Jalankan `${js}` di `<script>` terpisah di dalam IIFE terisolasi + `try/catch`:
       ```html
       <script>
       var DURATION = ${duration};
       var tl = gsap.timeline({paused:true});
       tl.fromTo('.rig', {opacity:0, scale:1.05, filter:'blur(5px)'}, {opacity:1, scale:1, filter:'blur(0px)', duration:0.38, ease:'power3.out'}, 0);
       tl.to('.rig', {opacity:0, scale:0.96, duration:0.35, ease:'power2.in'}, ${Math.max(0.5, duration - 0.35)});
       window.OPENER = {
         ready: false,
         DURATION: DURATION,
         tl: tl,
         seek: function (t) {
           tl.pause();
           tl.time(Math.max(0, Math.min(Number(t) || 0, DURATION)));
         }
       };
       </script>
       <script>
       (function (tl, gsap, DURATION) {
         try {
           ${sanitizedJs}
         } catch (err) {
           console.error('[custom-motion-js]', err && err.message ? err.message : String(err));
         }
       })(window.OPENER.tl, window.gsap, window.OPENER.DURATION);
       window.OPENER.tl.pause(0);
       window.OPENER.ready = true;
       ${DEBUG_JS}
       </script>
       ```
2. **Normalisasi deklarasi ulang `tl` (`sanitizeCustomJs`):**
   - Sebelum menyisipkan `${js}`, tambahkan helper kecil `normalizeCustomMotionJs(js: string): string` di `motion-templates.ts`:
     - Jika ditemukan pola `/(?:^|[\r\n;])\s*(?:const|let|var)\s+tl\s*=\s*gsap\.timeline\s*\([^)]*\)\s*;?/g`, ganti menjadi komentar `/* reused host tl */` agar timeline buatan AI otomatis menempel ke host `tl` (sehingga `.rig` handover + `OPENER.seek()` tetap bekerja) dan tidak melempar `SyntaxError` meski AI lupa aturan.
   - Pastikan fungsi `validateCustomCuePayload()` tetap menjalankan semua guardrail keamanan eksisting (ukuran 32KB/12KB/12KB, larangan `http://`/`https://`, `fetch`, `setTimeout`, dll.).

---

### Bagian B — Observabilitas Error Chromium & Isolasi Kegagalan per Cue (`render-service/src/motion-renderer.ts`)

1. **Tangkap `pageerror` dan `console` error per cue:**
   - Di `renderSingleCue()` ([motion-renderer.ts](file:///d:/Project/Project%20Shortscraft/render-service/src/motion-renderer.ts#L196-L223)), pasang listener:
     ```ts
     const pageErrors: string[] = [];
     page.on("pageerror", (err) => {
       const msg = err instanceof Error ? err.message : String(err);
       pageErrors.push(msg);
       console.error(`[motion-renderer] cue ${cue.id} pageerror: ${msg}`);
     });
     ```
   - Jika `waitForFunction(() => Boolean(window.OPENER?.ready))` gagal atau timeout, sertakan `pageErrors.join("; ")` pada pesan error agar penyebabnya langsung terlihat di log Colab.
2. **Jangan matikan cue lain saat 1 cue gagal:**
   - Pada `renderSingleCue()`, bungkus blok render `custom_html` dengan `try/catch` yang mencatat `console.warn(\`[motion-renderer] cue ${cue.id} failed and was skipped: ...\`)` lalu kembalikan `null` (konsisten dengan perilaku line 191 saat payload ditolak), sehingga 1 cue bermasalah tidak membatalkan cue lain yang valid dalam klip yang sama.

---

### Bagian C — Log Peringatan Drop di `sanitize_motion_cues()` (`backend/hooks/agent_hook.py`)

1. **Catat alasan setiap cue yang dibuang:**
   - Di `sanitize_motion_cues()` ([agent_hook.py](file:///d:/Project/Project%20Shortscraft/backend/hooks/agent_hook.py#L410-L520)), simpan list `dropped: List[str] = []` dengan alasan spesifik:
     - `invalid_template` (sekaligus deteksi hint jika ada `template_id` tetapi `template` kosong).
     - `illustration_only_non_custom`
     - `invalid_timing` / `exceeds_clip_tail`
     - `unsafe_custom_html`
     - `overlap_gap`
   - Jika `dropped` tidak kosong, cetak 1 baris ringkas:
     ```python
     print(
         f"⚠️ [motion-sanitize] Dropped {len(dropped)}/{len(candidates)} cue(s): {', '.join(dropped[:5])}",
         flush=True,
     )
     ```
2. **Guard peringatan pada `submit_agent_clips()`:**
   - Jika clip input membawa key `motion_cues` non-kosong tetapi hasil `sanitize_motion_cues()` menjadi `0`, cetak warning tegas:
     `⚠️ [AGENT HOOK] All submitted motion_cues were rejected by sanitizer — check template/data schema!`

---

### Bagian D — Sinkronisasi Otomatis Override Terbaru saat Re-run Phase 5 (`backend/main.py`)

1. **Prioritaskan `agent_clips_override.json` bila lebih baru dari `*_metadata.json`:**
   - Di `_load_existing_clips_data(output_dir)` ([main.py](file:///d:/Project/Project%20Shortscraft/backend/main.py#L1673-L1700)):
     - Muat `*_metadata.json` terbaru seperti biasa (`meta_data, meta_path, base_name`).
     - Cek apakah `agent_clips_override.json` ada, valid (`shorts` non-kosong), dan `os.path.getmtime(override_path) > os.path.getmtime(meta_path)`.
     - Jika ya, ganti `meta_data["shorts"] = override_data["shorts"]` (tetap mempertahankan `transcript`, `source_video`, `output_format`, `base_name` dari `*_metadata.json`) dan cetak:
       `♻️ [AGENT HOOK] Loaded newer agent_clips_override.json into existing metadata for rerun.`
   - Dampak: Setelah perbaikan `motion_cues` dikirim ulang ke Colab, pengguna cukup klik **Re-run Phase 5 (Remotion Subs)** tanpa perlu menjalankan cell sync manual di Colab.

---

### Bagian E — Update Dokumentasi Aturan OPT13 (`docs/BANG_MOTION_OPT13_ILLUSTRATION_ONLY_STYLES.md`)

- Pertahankan **Aturan #4 (Nested `<g>` untuk GSAP + SVG)** dan tambahkan **Aturan #5 (Host `tl` Contract)**:
  - Dilarang mendeklarasikan `const tl` / `let tl` / `var tl` di `data.js`. Gunakan langsung `tl` yang disuntikkan renderer agar animasi masuk/keluar `.rig` dan `window.OPENER.seek()` bekerja 100% deterministik.

---

## 3. Rencana Validasi Ringan (Lokal, Tanpa Render Berat)

1. **Render-service unit tests** (`cd render-service; npm run build; node --test dist/motion-templates.test.js dist/motion-cue-schema.test.js dist/motion-renderer.test.js`):
   - Tambah test `normalizeCustomMotionJs` & `buildCustomMotionHtml`:
     - Payload `data.js` dengan `const tl = gsap.timeline(); tl.to(...)` tidak memicu `SyntaxError` saat dicek dengan `new Function(...)` dan tetap menyertakan `window.OPENER.ready = true`.
     - Payload `data.js` yang melempar `Error` runtime tetap menyelesaikan eksekusi `<script>` dan menandai `window.OPENER.ready = true`.
2. **Backend pytest** (`python -m pytest backend/tests/test_motion_cues.py -v`):
   - Test `sanitize_motion_cues()` mencetak warning `[motion-sanitize] Dropped` saat `template_id` salah dipakai atau cue overlap.
   - Test `_load_existing_clips_data()` memakai `shorts` dari `agent_clips_override.json` ketika `mtime` override lebih baru dari `*_metadata.json`, dan tetap memakai `*_metadata.json` ketika `*_metadata.json` lebih baru.
3. **Colab Verification (Manual oleh User setelah push):**
   - Pull commit OPT14 di Colab, rebuild `render-service` (`npm run build`), restart `:3100` & `:8001`.
   - Uji 1 klip Mode 2 (`ink_motion` / `origami` / `clay_motion`) dan verifikasi log `[motion-renderer] cue cue_1 (custom_html/cutaway) -> ... frames` tampil penuh di video final.

---

## 4. Urutan Eksekusi (Ringkas)

1. Edit `render-service/src/motion-templates.ts` (IIFE isolation + `normalizeCustomMotionJs` + separate `OPENER` script block).
2. Edit `render-service/src/motion-renderer.ts` (`pageerror` telemetry + per-cue catch fallback).
3. Edit `backend/hooks/agent_hook.py` (warning log untuk dropped cues & 0-cue reject).
4. Edit `backend/main.py` (`_load_existing_clips_data` override-mtime merge).
5. Tambah/update unit tests (`render-service` + `backend/tests/`) dan jalankan validasi lokal.
6. Update `docs/BANG_MOTION_OPT13_ILLUSTRATION_ONLY_STYLES.md` (Aturan #5).
7. Commit & push ke `origin/main` setelah persetujuan user.
