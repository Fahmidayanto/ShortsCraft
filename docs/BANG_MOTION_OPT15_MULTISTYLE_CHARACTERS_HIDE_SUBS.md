# BANG MOTION OPT15 — Multi-Style Mixing, Generative Animated Characters, Clean Copy & Hide Subtitles on Cutaway

> **Status:** Planned (Siap Eksekusi)  
> **Scope:** `backend/hooks/agent_hook.py`, `backend/pipeline/dynamic_captions.py`, `render-service/src/motion-templates.ts`, `backend/services/marketing_campaign.py` (prompt), `docs/BANG_MOTION_OPT13_ILLUSTRATION_ONLY_STYLES.md`, tests (`backend/tests/`, `render-service/src/`)  
> **Tujuan:** Menghapus label nama style di layar, membuka campuran lintas style dalam 1 video, menjadikan karakter ilustrasi bergerak secara generatif (bukan hardcode/template statis), dan menyembunyikan subtitle selama ilustrasi full-screen (`cutaway`) aktif.

---

## 1. Ringkasan 4 Perubahan Utama

| # | Kebutuhan User | Perubahan Teknis | Owning Module |
|---|---|---|---|
| **1** | **Hapus tulisan nama style** (`CLAY MOTION ·`, `INK MOTION ·`, `ORIGAMI ·`) & rapikan padding teks pill | Larang nama teknik/style di kicker/title ilustrasi; tambahkan sanitasi/peringatan + standar padding pill minimal `48px` kiri-kanan agar teks tidak mepet tepi. | `docs/BANG_MOTION_OPT13_*.md`, prompt kurasi, `render-service/src/motion-templates.ts` |
| **2** | **Bebaskan multi-style dalam 1 video** (tidak dikunci hanya `clay_motion` saja) | Hapus blok kunci `dominant_style` / `dominantStyle` sehingga tiap cue dalam 1 klip bebas memilih `ink_motion`, `clay_motion`, atau `origami` sesuai beat narasi. | [agent_hook.py](file:///d:/Project/Project%20Shortscraft/backend/hooks/agent_hook.py#L532-L542), `render-service/src/motion-templates.ts` |
| **3** | **Ilustrasi karakter bergerak generatif (TIDAK di-hardcode)** | Definisikan **Procedural SVG Character Rigging Grammar** (5-bagian artikulasi nested `<g>` + generative brief dari transkrip) agar AI menggambar karakter baru yang relevan dengan cerita & bergaya sesuai style cue, bukan memakai sprite/template karakter tetap. | Prompt Mode 1/Mode 2, `docs/BANG_MOTION_OPT13_*.md` |
| **4** | **Sembunyikan subtitle saat ilustrasi full-screen (`cutaway`) aktif** | Tambah helper `_cutaway_covers_range()` di [dynamic_captions.py](file:///d:/Project/Project%20Shortscraft/backend/pipeline/dynamic_captions.py#L2161) dan skip phrase yang tumpang tindih dengan cue `cutaway` di ke-5 preset builder; `overlay_card` tetap memakai band bawah OPT11 (`70%–84%`). Perluas `.illus-stage` ke `84%` karena bawah layar kini bebas subtitle. | [dynamic_captions.py](file:///d:/Project/Project%20Shortscraft/backend/pipeline/dynamic_captions.py#L551), `render-service/src/motion-templates.ts` |

---

## 2. Detail Implementasi per Modul

### Bagian A — Hapus Kunci 1-Style (`dominant_style`) agar 1 Video Bisa Campur Style

1. **Backend (`backend/hooks/agent_hook.py`):**
   - Pada `sanitize_motion_cues()` ([agent_hook.py](file:///d:/Project/Project%20Shortscraft/backend/hooks/agent_hook.py#L532-L542)), **hapus** blok `dominant_style` yang menimpa semua `cue["style"]` dengan style cue pertama.
   - Setiap cue `custom_html` tetap memvalidasi `style` terhadap whitelist `MOTION_STYLES = ("ink_motion", "clay_motion", "origami")`, tetapi kini **Cue 1 bisa `clay_motion`, Cue 2 `ink_motion`, Cue 3 `origami`** di dalam 1 klip yang sama.
2. **Render Service (`render-service/src/motion-templates.ts`):**
   - Pada `sanitizeMotionCues()`, **hapus** blok `dominantStyle` yang menyamakan `cue.style` antar cue, sehingga renderer mempertahankan variasi style per cue dari backend.
   - Perbarui unit test eksisting (`test_one_clip_locks_one_illustration_style` di `backend/tests/test_motion_cues.py` dan `one clip locks one illustration style` di `render-service/src/motion-templates.test.ts`) menjadi tes **multi-style preservation**: 3 cue dengan `clay_motion`, `ink_motion`, `origami` dalam 1 klip masing-masing mempertahankan `style`-nya sendiri.

---

### Bagian B — Sembunyikan Subtitle Saat Ilustrasi `cutaway` Aktif (`backend/pipeline/dynamic_captions.py`)

Saat cue `cutaway` (ilustrasi full-screen) menutupi layar, menampilkan subtitle di bawah membuat layar penuh sesak dan membagi fokus mata.

1. **Tambah Helper `_cutaway_covers_range(cues, start_sec, end_sec)`:**
   - Tepat di bawah `_cue_covers_range()` ([dynamic_captions.py](file:///d:/Project/Project%20Shortscraft/backend/pipeline/dynamic_captions.py#L2161)):
     ```python
     def _cutaway_covers_range(cues, start_sec, end_sec):
         """True when a full-screen cutaway motion cue covers the phrase window."""
         if not cues:
             return False
         cutaways = [
             c for c in cues
             if isinstance(c, dict) and str(c.get("mode") or "cutaway") == "cutaway"
         ]
         return _cue_covers_range(cutaways, start_sec, end_sec)
     ```
2. **Filter Phrase di Seluruh 5 Preset Builder:**
   - Pada ke-5 builder di `backend/pipeline/dynamic_captions.py`:
     - `build_dynamic_plan` (`L551`)
     - `build_cinematic_plan` (`L874`)
     - `build_beveled_cutout_plan` (`L1282`)
     - `build_slime_drip_plan` (`L1751`)
     - `build_neon_scribble_plan` (`L2300`)
   - Sebelum merender/menambahkan phrase ke output plan, cek:
     ```python
     if _cutaway_covers_range(motion_cues, phrase["start"], phrase["end"]):
         continue
     ```
   - **Perilaku `overlay_card` tetap aman:** Untuk cue `mode == "overlay_card"` (pembicara masih terlihat), `_cutaway_covers_range()` mengembalikan `False` dan `_cue_covers_range()` tetap memindahkan subtitle ke band bawah OPT11 (`70%–84%`) seperti sebelumnya.
   - **Edge-case boundary (transisi halus):** Gunakan overlap minimal (mis. midpoint phrase `(start + end) / 2` berada di dalam `[cue_start, cue_end]` atau overlap `>= 0.15s`) agar kata terakhir tepat sebelum cutaway tidak terpotong terlalu dini dan kata pertama setelah cutaway langsung muncul normal.
3. **Perluas Safe Stage Ilustrasi (`render-service/src/motion-templates.ts`):**
   - Karena subtitle tidak muncul saat `cutaway`, naikkan `.illus-stage` dari `height: 68%` menjadi `height: 84%` (tetap menyisakan ruang aman bottom UI TikTok/Reels ~16% di paling bawah).

---

### Bagian C — Hapus Label Nama Style & Standar Padding Teks

1. **Dilarang Menulis Nama Style di Layar:**
   - Kicker/eyebrow dan title ilustrasi **TIDAK BOLEH** mengandung kata `"CLAY MOTION"`, `"CLAYMATION"`, `"INK MOTION"`, `"ORIGAMI"`, atau nama teknik visual lainnya.
   - Contoh benar: `WORST ADVICE`, `REALITA LAYOFF`, `PROSES 4 BULAN`, `RUMUS BARU`.
2. **Padding Aman pada Pill / Banner SVG:**
   - Setiap teks di dalam pill/banner `<rect>` wajib menyisakan ruang horizontal minimal **48px di kiri dan 48px di kanan** (`textWidth <= rectWidth - 96`).
   - Jika teks > 24 karakter, perkecil `font-size` (maks `26–28px`) atau persingkat kalimat menjadi maksimal **4–5 kata** agar tidak pernah menabrak/terpotong tepi pill.

---

### Bagian D — Generative Animated Characters (TIDAK Di-Hardcode!)

Agar ilustrasi hidup dan tidak monoton seperti kotak teks statis, **jangan membuat template/sprite karakter hardcoded** (yang akan membuat semua video terlihat sama). Alih-alih, AI agent (Mode 2 & Mode 1) wajib menggambar **karakter SVG baru dari nol** berdasarkan konteks transkrip dengan mengikuti **Procedural Character Rigging Grammar**:

#### 1. Generative Character Brief (Diturunkan Otomatis dari Transkrip)
Sebelum menulis SVG sebuah scene, AI menentukan 5 atribut dari kalimat yang sedang diucapkan:
- **Role / Tokoh:** siapa subjek kalimatnya? (mis. *anak sekolah terima uang jajan*, *karyawan korporasi lepas jaket*, *investor bingung pegang blueprint*, *orang tua menabung di brankas*).
- **Emotion / Ekspresi:** `curious`, `stressed`, `confident`, `surprised`, `relieved` (mengatur bentuk alis, mata, dan mulut).
- **Action Verb / Gerakan Utama:** 1 aksi nyata yang dianimasikan 30fps (mis. *menjatuhkan koin ke toples*, *menggaruk kepala bingung*, *membuka gulungan blueprint*, *mengangkat perisai*, *melambaikan tangan menolak*).
- **Interactive Prop:** objek nyata yang dipegang/berinteraksi dengan tangan karakter (koin, dompet, jaket, tas belanja, koper, palu, blueprint).
- **Art Style Finish:** karakter digambar mengikuti style cue tersebut:
  - **`clay_motion`:** bentuk bulat empuk (`rx`/`ry` besar), `radialGradient` highlight putih lembut + `feDropShadow`, proporsi chubby/playful.
  - **`ink_motion`:** garis pena tinta tegas (`stroke-width: 6–8`, `stroke-linecap="round"`), animasi gambar garis `strokeDashoffset` + arsir/accent warna terbatas.
  - **`origami`:** karakter geometris faset poligon (`<polygon>`) dengan lipatan kertas terang-gelap dan bayangan lipatan tajam.

#### 2. 5-Part Articulated Nested `<g>` Rig (Wajib untuk Semua Karakter)
Setiap bagian tubuh yang bergerak **WAJIB** memakai pola nested `<g transform="translate(X, Y)"><g id="part">...</g></g>` + host `tl` (tanpa `const tl`) agar GSAP 3 tidak menimpa posisi dasar:

1. **`char-body` (Idle Breathing):** gerak naik-turun halus `y: -5`, durasi `1.1s`, `ease: 'sine.inOut', yoyo: true, repeat: -1`.
2. **`char-head` + `char-eyes` (Ekspresi Hidup):** anggukan/gelengan ringan `rotation: ±4`, kedipan mata singkat `scaleY: 0.1` (`duration: 0.08`, `yoyo: true`), dan gerak alis sesuai emosi.
3. **`char-arm-action` (Aksi Utama):** pivot di bahu (`transformOrigin: 'top center'` atau titik sendi), menggerakkan lengan untuk menunjuk, menjatuhkan koin, mengangkat benda, atau memberi gestur penekanan tepat di beat narasi.
4. **`char-prop` (Objek Interaktif):** bergerak selaras dengan lengan karakter (mis. koin meluncur dari tangan masuk ke celah toples/brankas, atau kertas blueprint terbuka).
5. **`char-fx` (Aksen Emosi Non-Neon):** tanda tanya `?`, percikan ide, garis gerak, atau tetesan keringat tipis muncul di beat klimaks (`back.out(1.4)`).

#### 3. Aturan Anti-Monoton Lintas Cue dalam 1 Video
- Minimal **2 dari 3 cue** dalam 1 klip wajib memiliki karakter bergerak atau interaksi objek manusiawi (bukan 3 cue berisi kotak/kartu teks semua).
- Tidak boleh mengulang komposisi layout atau style yang sama persis di 2 cue berurutan bila tersedia variasi style (`clay_motion` → `ink_motion` → `origami`).

---

## 3. Rencana Validasi Ringan (Lokal, Tanpa Render Berat)

1. **Backend `pytest`** (`python -m pytest backend/tests/test_motion_cues.py backend/tests/test_caption_cue_band.py -v`):
   - **Multi-style test:** 1 klip dengan 3 cue (`clay_motion`, `ink_motion`, `origami`) tetap mempertahankan masing-masing style-nya (tidak dipaksa jadi 1 style).
   - **Cutaway hide-subtitle test:** Di seluruh 5 preset (`dynamic`, `cinematic_split`, `beveled_cutout`, `slime_drip`, `neon_scribble`), phrase yang tumpang tindih dengan cue `mode="cutaway"` **tidak muncul** di hasil plan, sedangkan phrase di luar cue tetap muncul normal dan phrase saat `mode="overlay_card"` tetap pindah ke band bawah (`70%–84%`).
2. **Render-Service tests** (`cd render-service; npm run build; node --test dist/motion-templates.test.js dist/motion-cue-schema.test.js dist/motion-renderer.test.js`):
   - Test `sanitizeMotionCues()` mempertahankan multi-style dalam 1 klip.
   - Test `.illus-stage` memakai height aman baru (`84%`).
3. **Manual E2E di Colab (oleh User setelah push):**
   - Pull & restart `:3100` + `:8001`, jalankan 1 klip baru Mode 2:
     - Verifikasi 3 cue memakai variasi style (mis. `clay_motion` + `ink_motion` + `origami`).
     - Verifikasi tidak ada tulisan `CLAY MOTION` / `INK MOTION` / `ORIGAMI` di layar.
     - Verifikasi karakter SVG bergerak halus 30fps di dalam ilustrasi.
     - Verifikasi subtitle **hilang bersih** saat ilustrasi `cutaway` tampil dan muncul kembali saat kembali ke pembicara.

---

## 4. Urutan Eksekusi

1. Hapus `dominant_style` lock di `backend/hooks/agent_hook.py` dan `render-service/src/motion-templates.ts`.
2. Tambah `_cutaway_covers_range()` + skip phrase saat `cutaway` di 5 builder `backend/pipeline/dynamic_captions.py` + perluas `.illus-stage` di `render-service/src/motion-templates.ts`.
3. Perbarui `docs/BANG_MOTION_OPT13_ILLUSTRATION_ONLY_STYLES.md` (larangan label style, padding pill, multi-style bebas, dan Procedural Character Rigging Grammar).
4. Tambah & perbarui unit tests di `backend/tests/` dan `render-service/src/motion-templates.test.ts`, lalu jalankan seluruh suite lokal.
5. Commit & push ke `origin/main` setelah persetujuan user.
