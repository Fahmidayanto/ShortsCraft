# BANG MOTION OPT11: Zona Subtitles Aman dari Cue (Tabrakan Cue vs Subtitle)

> **Status:** selesai (implementasi + unit test lokal, tanpa render Chromium)
> **Lingkup:** `backend/pipeline/dynamic_captions.py`, `backend/engine/subtitles.py`, `backend/tests/test_neon_scribble.py`

## 1. Masalah

Cue motion graphic menempati band atas frame (kontrak: `overlay_card` 18%–62%, `cutaway` kartu ter-center berakhir di atas ~65% dengan `stat_compare` ~68%, lihat OPT9), sedangkan subtitle harus duduk di band bawah (68%–84% / zona 72%–88%).

Planner subtitle tidak tahu ada cue: `generate_ass()` sudah menerima `motion_cues`, tetapi tidak meneruskannya ke plan builder. Akibatnya anchor `y` bisa jatuh di band atas:

- `alignment="top"` → `y = height * 0.22` (persis lantai clamp Remotion `posY`),
- side-punch slot `head` → `center_y = height * 0.32`,
- fallback body-detection `top` → `height * 0.22`.

Hasil render: pita neon + badge menimpa baris teks kartu motion, dan subtitle menutupi isi kartu.

## 2. Perubahan

1. **`dynamic_captions.py`** — helper baru `_cue_covers_range(cues, start_sec, end_sec)` (waktu cue klip-relative, sama dengan waktu phrase) plus konstanta band: `MOTION_CUE_CAPTION_BAND_TOP = 0.70`, `BOTTOM = 0.84`, `FALLBACK = 0.78`.
2. Kelima plan builder (`dynamic`, `cinematic`, `beveled_cutout`, `slime_drip`, `neon_scribble`) menerima `motion_cues=None`. Untuk phrase yang beririsan dengan cue:
   - scan side-punch dilewati (`captionSide` tetap `None`, `verticalSlot` = `bottom`),
   - `center_y` dipaksa ke band subtitle: nilai body-detection **hanya dipertahankan bila seluruh kotak teksnya sudah berada di dalam band**; kalau tidak, blok teks turun ke `0.78 * height` (lalu dijepit agar tetap di band),
   - `center_x` dipusatkan ke `width * 0.50`.
3. **`engine/subtitles.py`** — `generate_ass()` meneruskan `motion_cues` ke kelima builder.

Di luar jendela cue, perilaku plan tidak berubah sama sekali.

## 3. Validasi

```powershell
cd backend
python -m pytest tests/test_neon_scribble.py -q
```

- `tests/test_neon_scribble.py`: 7 pass (4 lama + 3 baru: deteksi overlap cue, caption turun dari head band saat cue main, side-punch dibuang saat cue main).
- Probe plan builder (tanpa render): `alignment="top"` tanpa cue → `y = 422` (22%); dengan cue → `y = 1498` (78%). Fifth preset behave sama.
- Cek baseline: `tests/test_dynamic_captions.py` (5 fail), `tests/test_side_punch.py` (6 fail), `tests/test_agent_hook.py` (1 fail) gagal identik **sebelum** perubahan (modul `dynamic_captions` sudah pindah ke `pipeline/`, mismatch metrik font, route `preview_dynamic_subtitles`).

## 4. Definition of Done

- [x] Cue dan subtitle tidak pernah berbagi band yang sama.
- [x] Side-punch atas tetap hidup di luar jendela cue.
- [x] Fallback ASS memakai plan yang sama, jadi jalur ASS ikut terlindungi.
- [ ] Verifikasi visual frame nyata (butuh render Chromium/FFmpeg).

## 5. Perbaikan lanjutan: batas kotak teks, bukan titik tengah

Versi pertama hanya memeriksa `center_y` (titik tengah caption) terhadap band, jadi caption
dua baris atau caption tinggi yang pusatnya sudah di dalam band tetap bisa naik ke area cue
(yang berakhir sekitar 68%). Contoh terukur pada `dynamic` dengan `alignment="bottom"`:
atas kotak lama `0.684` (masih di area cue), setelah perbaikan `0.734`.

Perbaikannya:

1. Helper baru `_caption_band_center(center_y, block_height, height)` di `dynamic_captions.py`
   menghitung batas atas/bawah kotak teks dan hanya mempertahankan posisi lama bila
   **seluruh** kotak berada di dalam band. Kalau tidak, posisi dijepit di dalam band; kalau
   kotaknya lebih tinggi dari band, tepi atasnya tetap dikunci di `MOTION_CUE_CAPTION_BAND_TOP`.
2. Kelima plan builder memanggil helper itu setelah tinggi blok teksnya dihitung, bukan
   sebelum, karena batas kotak baru diketahui setelah baris dan skala fontnya dihitung.
3. `backend/hooks/agent_hook.py` kini memaksa `lower_third` menjadi `overlay_card`, sama
   seperti `render-service/src/motion-templates.ts`. Sebelumnya backend menghitung jarak
   cue dengan aturan `cutaway` (3.0s) sementara renderer memakai aturan `overlay_card`
   (1.5s), sehingga kedua sisi bisa memutuskan cue yang berbeda dari daftar yang sama.

Validasi:

```powershell
cd backend
python -m pytest tests/test_motion_cues.py tests/test_dynamic_captions.py tests/test_neon_scribble.py -q
cd ../render-service
npm test
```

- `tests/test_motion_cues.py`: `test_lower_third_always_renders_as_an_overlay_card` dan
  `test_a_lower_third_needs_the_same_gap_as_the_renderer_uses` (sebelum perbaikan cue kedua
  dibuang backend).
- `tests/test_dynamic_captions.py`: `test_caption_box_clears_the_cue_band_not_only_its_middle`
  (gagal di bawah aturan lama: `1313.99 < 1344.0`).
- `render-service`: `a lower third is an overlay card on both sides of the gate`.
