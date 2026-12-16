# Plan Optimasi 13: Illustration-Only Guard, Auto Camera Handover & 3 Art Styles (`ink_motion`, `clay_motion`, `origami`)

> **Status:** Planned  
> **Lingkup:** `backend/hooks/agent_hook.py`, `render-service/src/motion-templates.ts`, `ShortsCraft_Colab_A100.ipynb`, unit tests ringan  
> **Target:** Mengunci pipeline agar hanya merender ilustrasi SVG + GSAP (`custom_html`) tanpa bocor template kartu kaku, memasang transisi kamera masuk/keluar otomatis pada shell `custom_html`, dan menetapkan 3 gaya ilustrasi resmi (**Ink Motion**, **Claymation**, **Origami**).

---

## 1. Masalah Saat Ini

1. **Template Kartu Masih Bisa Bocor via Fallback:**
   - Saat tunnel Colab sempat timeout, Groq Mode 1 fallback (`auto_curate_hypit_clip`) mengambil alih dan menyuntikkan template kartu standar (`checklist_steps`, `cause_effect`, `quote_callout`).
2. **Shell `custom_html` Belum Punya Transisi Kamera Otomatis:**
   - Di `buildCustomMotionHtml()` (`render-service/src/motion-templates.ts`), `.rig` belum otomatis diberi animasi masuk (*focus-in*) dan keluar (*pull-back*). Jika `js` kustom tidak menulisnya manual, ilustrasi masuk dan keluar dengan *hard-cut* kaku.
3. **Timeout Tunggu Agent Terlalu Singkat di Colab:**
   - `AGENT_WAIT_SECONDS` di Cell 6 masih `60` detik, terlalu sempit saat Mode 2 merancang 2–4 ilustrasi SVG kustom.

---

## 2. Desain Perubahan

### A. Guard `MOTION_ILLUSTRATION_ONLY` (Python & TypeScript Sinkron)
1. Baca env `MOTION_ILLUSTRATION_ONLY` (`"1"`/`"true"`/`"yes"`, default `"0"` agar backward-compatible untuk test lama).
2. Saat `MOTION_ILLUSTRATION_ONLY` aktif:
   - Di `sanitize_motion_cues()` (`backend/hooks/agent_hook.py`) dan `sanitizeMotionCues()` (`render-service/src/motion-templates.ts`), **hanya cue dengan `template == "custom_html"` yang diloloskan**; seluruh template kartu kaku otomatis di-drop.
   - *(Catatan: pastikan `ALLOW_CUSTOM_MOTION_HTML=1` juga aktif di `render-service` saat `MOTION_ILLUSTRATION_ONLY=1`.)*

### B. Auto Camera Handover pada `buildCustomMotionHtml()`
- Di `buildCustomMotionHtml()` (`render-service/src/motion-templates.ts`), tambahkan animasi `.rig` deterministik di `tl` sebelum menjalankan `${js}` (mengikuti `personality` & `entrance`/`exit` cue):
  - **Enter (`0.00s – 0.38s`):** *optical focus-in* + *glide* (`opacity: 0 -> 1`, `scale: 1.05 -> 1.0`, `filter: blur(5px) -> blur(0px)` — bukan glow) pada `.rig`.
  - **Exit (`DURATION - 0.35s` sampai `DURATION`):** *pull-back* halus (`opacity: 1 -> 0`, `scale: 1.0 -> 0.96`) pada `.rig`.
- Dengan ini, snippet `js` tiap ilustrasi cukup fokus pada animasi objek SVG internal tanpa perlu mengulang kode transisi pembicara → ilustrasi.

### C. Standar 3 Gaya Ilustrasi Resmi & Pemilihan Otomatis di Phase 3 (AI Analysis)
Tambahkan field metadata opsional `style` pada cue (`ink_motion` | `clay_motion` | `origami`) yang diteruskan aman di sanitizer. Pada **Phase 3 (AI Analysis / Mode 2 Visual Director)**, AI membaca keseluruhan transkrip klip lalu **memilih otomatis 1 style yang paling cocok dengan nuansa topik** dan menguncinya untuk seluruh cue dalam klip tersebut (tidak dicampur-aduk):

| Style | Kapan Dipilih oleh AI Analysis | Ciri Visual & Gerak (Offline SVG + CSS + GSAP) | Referensi Preview |
| :--- | :--- | :--- | :--- |
| **`ink_motion`** | Topik mendalam, refleksi, mindset, filosofi, sejarah, atau analogi emosional (*spiral down*, *lepas jaket*, *fokus prioritas*). | Kertas *warm off-white* (`#F4EFE4`), garis pena organik (`stroke-dashoffset` draw-on + filter `feTurbulence` tipis), aksen tunggal `#B24A2E` / `#3E6B48`. | `docs/previews/preview_style_ink_motion_9x16.html` |
| **`clay_motion`** | Edukasi santai, kebiasaan harian, tips keuangan/aset, atau analogi ringan (*skill → habit → aset*). | Bentuk SVG membulat lembut dengan *radial matte shading* & bayangan lunak (nol neon/glassmorphism), animasi *squash-and-stretch* **smooth 30fps** (`power3.out`, `power2.inOut`, `back.out(1.4)` — tanpa `steps()`). | `docs/previews/preview_style_clay_motion_9x16.html` |
| **`origami`** | Strategi bisnis, transformasi, tahapan proses, arsitektur sistem, atau konsep teknologi/AI (*agentic AI*, *flywheel*, *naik level*). | Poligon kertas editorial dengan garis lipatan (*crease*) terang-gelap, dianimasikan melipat/membuka memakai CSS 3D `perspective` + `rotateX`/`rotateY` pada engsel lipatan. | `docs/previews/preview_style_origami_9x16.html` |

**Aturan Konsistensi Pemilihan Style:**
1. **Multi-style bebas per beat:** Tiap cue `custom_html` dalam 1 klip boleh memilih style sendiri (`clay_motion`, `ink_motion`, `origami`) sesuai beat narasi — tidak dikunci 1 style untuk seluruh klip.
2. **Validasi aman:** Field `style` divalidasi ketat terhadap whitelist `("ink_motion", "clay_motion", "origami")` (nilai tak dikenal diabaikan tanpa membuang cue).
3. **Zona aman wajib:** Seluruh ilustrasi ditempatkan dalam `.illus-stage` (`height: 84%`) karena subtitle utama disembunyikan saat cue `mode="cutaway"` aktif (OPT15); cue `mode="overlay_card"` tetap memakai band bawah OPT11 (`70%–84%`).
4. **Aturan Nested `<g>` (Wajib untuk GSAP + SVG):** Dilarang menganimasikan `x`/`y`/`scale`/`rotation` langsung pada elemen `<g>` yang memiliki atribut `transform="translate(X, Y)"` (GSAP 3 akan menimpa `translate` menjadi `0, 0` sehingga objek tersedot ke tepi atas). Selalu pisahkan: `<g transform="translate(X, Y)">` (posisi statis) membungkus `<g id="...">` (target animasi GSAP).
5. **Aturan Host `tl` Contract:** Dilarang mendeklarasikan `const tl` / `let tl` / `var tl` di `data.js`. Gunakan langsung host `tl` yang disuntikkan renderer (`tl.to(...)`, `tl.fromTo(...)`, dll.) agar animasi masuk/keluar `.rig` dan `window.OPENER.seek()` bekerja 100% deterministik. (Renderer OPT14 menormalisasi deklarasi ulang `tl` menjadi komentar `/* reused host tl */`, tetapi menulisnya sesuai kontrak tetap wajib.)
6. **Dilarang Label Nama Style di Layar:** Kicker/eyebrow dan title ilustrasi TIDAK BOLEH mengandung kata `CLAY MOTION`, `CLAYMATION`, `INK MOTION`, `ORIGAMI`, atau nama teknik visual lain. Gunakan judul yang relevan dengan isi cerita (contoh: `WORST ADVICE`, `REALITA LAYOFF`, `PROSES 4 BULAN`).
7. **Padding Aman Pill/Banner SVG:** Setiap teks di dalam pill/banner `<rect>` wajib menyisakan ruang horizontal minimal **48px kiri dan 48px kanan** (`textWidth <= rectWidth - 96`). Jika teks > 24 karakter, perkecil `font-size` (maks `26–28px`) atau persingkat menjadi maksimal 4–5 kata.
8. **Procedural Character Rigging Grammar (Generatif, Bukan Hardcode):** AI wajib menggambar karakter SVG baru dari konteks transkrip tiap cue — bukan sprite/template statis. Tentukan Generative Character Brief dari 5 atribut: **Role/Tokoh**, **Emotion** (`curious`, `stressed`, `confident`, `surprised`, `relieved`), **Action Verb**, **Interactive Prop**, dan **Art Style Finish** (mengikuti style cue: `clay_motion` bulat empuk + radial matte + soft shadow; `ink_motion` garis tinta tegas + draw-on; `origami` poligon faset + crease terang-gelap). Setiap karakter wajib memakai 5-part nested `<g>` rig: `char-body` (napas idle), `char-head` + `char-eyes` (ekspresi & kedip), `char-arm-action` (aksi utama), `char-prop` (objek interaktif), `char-fx` (aksen emosi non-neon). Minimal 2 dari 3 cue dalam 1 klip wajib memiliki karakter bergerak/interaksi manusiawi, dan jangan mengulang komposisi+style sama persis di 2 cue berurutan bila variasi tersedia.

### D. Default Colab Mode 2 (`ShortsCraft_Colab_A100.ipynb`)
- Di **Cell 6**: saat `CURATION_MODE == "mode2_antigravity"`, set:
  - `AGENT_WAIT_SECONDS = "120"`
  - `ENABLE_GROQ_MOTION_CUES = "0"`
  - `MOTION_ILLUSTRATION_ONLY = "1"`
- Di **Cell 7**: teruskan `MOTION_ILLUSTRATION_ONLY` ke env `render-service` (bersama `ALLOW_CUSTOM_MOTION_HTML = "1"`).

---

## 3. File yang Akan Diubah

| File | Perubahan |
| :--- | :--- |
| `backend/hooks/agent_hook.py` | Tambah helper `illustration_only_enabled()` (`MOTION_ILLUSTRATION_ONLY`), filter hanya `custom_html` saat aktif, dan izinkan field opsional `style` (`ink_motion`, `clay_motion`, `origami`). |
| `render-service/src/motion-templates.ts` | Tambah `illustrationOnlyEnabled()`, filter di `sanitizeMotionCues()`, tambah auto `.rig` enter/exit di `buildCustomMotionHtml()`, dan izinkan field `style`. |
| `render-service/src/motion-cue-schema.ts` | Tambah `style: z.string().optional()` agar tidak ter-strip oleh Zod. |
| `ShortsCraft_Colab_A100.ipynb` | Update Cell 6 (`AGENT_WAIT_SECONDS=120`, `ENABLE_GROQ_MOTION_CUES=0`, `MOTION_ILLUSTRATION_ONLY=1` di Mode 2) & Cell 7 (teruskan `MOTION_ILLUSTRATION_ONLY` ke `:3100`). |
| `backend/tests/test_motion_cues.py` | Tambah unit test `MOTION_ILLUSTRATION_ONLY=1` menolak template kartu dan meloloskan `custom_html`, plus validasi `style`. |
| `render-service/src/motion-templates.test.ts` | Tambah unit test `MOTION_ILLUSTRATION_ONLY=1` dan verifikasi `.rig` auto enter/exit ada di output `buildCustomMotionHtml()`. |

---

## 4. Validasi Ringan Lokal (Tanpa Chromium / FFmpeg)

```powershell
# 1. Backend unit tests (< 1 detik)
python -m pytest backend/tests/test_motion_cues.py -v

# 2. Render-service typecheck & unit tests (< 3 detik, tanpa Chromium)
cd render-service
npm run build
node --import tsx --test src/motion-templates.test.ts
```

> **Testing Berat / Render Visual:** Dilakukan manual oleh user di **Google Colab GPU** setelah pull & rebuild `render-service`.

---

## 5. Definition of Done

- [ ] Dengan `MOTION_ILLUSTRATION_ONLY=1`, template kartu kaku otomatis ditolak di Python & TypeScript, hanya `custom_html` yang lolos.
- [ ] `buildCustomMotionHtml()` otomatis memasang transisi `.rig` masuk & keluar deterministik pada `tl`.
- [ ] Field `style` (`ink_motion`, `clay_motion`, `origami`) bertahan melewati sanitizer & Zod schema.
- [ ] `ShortsCraft_Colab_A100.ipynb` Cell 6 & 7 mengaktifkan konfigurasi Mode 2 ilustrasi (`AGENT_WAIT_SECONDS=120`, `ENABLE_GROQ_MOTION_CUES=0`, `MOTION_ILLUSTRATION_ONLY=1`, `ALLOW_CUSTOM_MOTION_HTML=1`).
- [ ] Seluruh unit test ringan lokal lulus.
