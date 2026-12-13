# Plan Optimasi 1: Dynamic `motion_cues` (Hapus Hardcode Maksimal 2)

> **Status:** **SELESAI** — implementasi + unit test hijau (`backend/tests/test_motion_cues.py` 21 test pass, `render-service/src/motion-templates.test.ts` 15 test pass)  
> **Target:** Biarkan AI kurator menentukan jumlah `motion_cues` secara dinamis sesuai kepadatan materi tiap klip, tanpa terpotong angka mati `2`.

### Catatan Implementasi

- **Batas jumlah cue** (`backend/hooks/agent_hook.py` → `_motion_cue_cap()`, dan `render-service/src/motion-templates.ts` → `motionCueCap()`):
  - `BANG_MOTION_MAX_CUES` kosong / `0` → **tanpa batas keras**; jumlah cue ditentukan guardrail waktu (head guard, tail guard, gap adaptif).
  - `BANG_MOTION_MAX_CUES=auto` → `max(2, floor((clip_duration - 5.0) / 7.0))`.
  - `BANG_MOTION_MAX_CUES=<angka>` → batas keras angka tersebut.
- **Gap adaptif per mode**: `cutaway` (layar penuh) butuh `3.0s`, `overlay_card` cukup `1.5s`; bila dua cue berdekatan, gap yang dipakai adalah nilai **terbesar** dari keduanya (cutaway menang).
- **Sortir**: kedua sanitizer mengurutkan kandidat berdasarkan `start_offset` menaik sebelum mengecek overlap, sehingga urutan dari agent maupun hasil anchor-snap tidak berpengaruh.
- Konstanta tetap: `MOTION_CUE_MIN_START = 3.5`, `MOTION_CUE_TAIL_GUARD = 1.5`, `MOTION_CUE_MIN_DURATION = 2.5`, `MOTION_CUE_MAX_DURATION = 5.5`.

---

## 1. Masalah Saat Ini

Saat ini batas `MOTION_CUE_MAX = 2` di-hardcode di 2 tempat:
1. `backend/hooks/agent_hook.py` (`MOTION_CUE_MAX = 2`, dipaksa stop di `sanitize_motion_cues()`).
2. `render-service/src/motion-templates.ts` (`export const MOTION_CUE_MAX = 2;`, dipaksa stop di `sanitizeMotionCues()`).

Akibatnya:
- Klip berdurasi `60–90s` yang punya 3–5 momen angka/list/kutipan penting tetap dipotong menjadi hanya 2 cue.
- Padahal aturan anti-overlap (`MOTION_CUE_MIN_GAP`), head guard (`MOTION_CUE_MIN_START`), dan tail guard (`MOTION_CUE_TAIL_GUARD`) sudah cukup menjaga ritme agar visual tidak bertabrakan.

---

## 2. Desain Perubahan

### A. Guardrail Dinamis Berbasis Durasi & Mode
Alih-alih membatasi paksa ke angka `2`:
1. **Safety cap tinggi / dinamis** (opsional via env `BANG_MOTION_MAX_CUES`, default `0` = unlimited atau dihitung `max(2, floor((clip_duration - 5.0) / 7.0))` jika diset).
2. **Jeda antar-cue (`MIN_GAP`) adaptif berdasarkan `mode`:**
   - `cutaway` (layar penuh): pertahankan gap `2.5s–3.0s` agar penonton sempat kembali melihat pembicara.
   - `overlay_card` (kartu mengambang): perbolehkan gap lebih rapat (`1.5s`) karena pembicara tetap terlihat.
3. **Konstanta Guardrail Tetap:**
   - `MOTION_CUE_MIN_START = 3.5` (hindari bentrok dengan hook awal klip).
   - `MOTION_CUE_TAIL_GUARD = 1.5` (hindari terpotong di akhir klip).
   - `MOTION_CUE_MIN_DURATION = 2.0` (atau `2.5`), `MOTION_CUE_MAX_DURATION = 5.5`.

### B. Urutan Sortir Sebelum Validasi Overlap
- Sortir daftar `cues` berdasarkan `start_offset` menaik sebelum dicek overlap, sehingga cue yang urutannya tidak berurutan tetap diproses konsisten setelah `snap_motion_cues_to_transcript()`.

---

## 3. File yang Akan Diubah

| File | Perubahan |
| :--- | :--- |
| `backend/hooks/agent_hook.py` | Ganti `MOTION_CUE_MAX = 2` menjadi configurable/dinamis (`BANG_MOTION_MAX_CUES` env, default tidak membatasi ke 2), sortir berdasar `start_offset`, dan bedakan gap `overlay_card` (`1.5s`) vs `cutaway` (`3.0s`). |
| `render-service/src/motion-templates.ts` | Sinkronkan `sanitizeMotionCues()` agar tidak memotong paksa di index 2 dan memakai aturan gap yang sama dengan backend. |
| `backend/tests/test_motion_cues.py` | Update test `test_caps_at_two_cues_*` menjadi test dynamic multi-cue (mis. 4 cue valid dalam klip 60s tetap lolos, cue overlap tetap dibuang). |
| `render-service/src/motion-templates.test.ts` | Update unit test sanitizer untuk 3–5 cue non-overlap + uji gap `overlay_card` vs `cutaway`. |

---

## 4. Validasi Ringan Lokal (Tanpa Chromium / FFmpeg)

Semua pengujian lokal **hanya** mengetes fungsi sanitizer & parser Python/TypeScript:

```powershell
# 1. Backend unit tests (< 1 detik)
pytest backend/tests/test_motion_cues.py -v

# 2. Render-service typecheck + unit test (< 3 detik, tanpa launch browser)
cd render-service
npm run build
npm test
```

> **Catatan:** Jangan jalankan render video/Chromium di laptop lokal. Verifikasi visual 4+ cue dilakukan langsung di **Google Colab GPU** setelah deploy/pull.

---

## 5. Definition of Done

- [x] Klip `65s` dengan 4 cue valid (non-overlap) lolos `sanitize_motion_cues()` di Python dan `sanitizeMotionCues()` di TypeScript.
- [x] Cue yang bertabrakan atau melewati `clip_duration - 1.5s` tetap tertolak otomatis.
- [x] Seluruh unit test ringan lokal lulus tanpa error.
- [ ] Verifikasi visual 4+ cue pada klip nyata → **Google Colab GPU** (menyesuai instruksi: tidak ada render Chromium/FFmpeg berat di laptop lokal).
