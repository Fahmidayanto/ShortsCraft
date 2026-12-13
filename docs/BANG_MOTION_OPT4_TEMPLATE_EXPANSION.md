# Plan Optimasi 4: Ekspansi Template & Transisi Sinematik Pembicara → Motion

> **Status:** ✅ **Selesai** (implementasi + verifikasi ringan lokal + inspeksi visual still)  
> **Referensi Skill:** `cinematic-camera`, `motion-graphics`, `article-highlights`, `terminal-inserts`  
> **Target:** Mengganti transisi *hard-cut* yang kaku saat beralih dari pembicara ke motion graphics dengan pergerakan kamera sinematik (`cinematic-camera`) + menambah variasi template editorial (`article_highlight`, `terminal_insert`, `timeline_progress`, `cause_effect`, `mini_callout`).

---

## 1. Masalah Saat Ini

1. **Transisi Pembicara → Motion Terasa Kaku:**
   - Saat ini cue `cutaway` langsung memotong (*hard cut*) wajah pembicara dengan panel statis, dan `overlay_card` hanya muncul standar tanpa *camera feel* atau transisi masuk/keluar yang menyatu.
2. **Variasi Template Terbatas (4 Template):**
   - Baru ada `stat_compare`, `checklist_steps`, `kinetic_punch`, `quote_callout`. Ketika cue dibuat dinamis (3–6 cue/klip), konten berita/riset atau topik teknis/CLI belum punya visual yang pas.
3. **Tema Surface Masih Monoton Gelap:**
   - Belum memanfaatkan variasi permukaan editorial dari `motion-graphics` (`warm_light`, `clean_dark`, `light_grid`, `dark_grid`) dan aturan anti-neon (`zero glow/bloom`).

---

## 2. Desain Perubahan

### A. Transisi Sinematik Pembicara → Motion (`cinematic-camera` + `motion-graphics`)
Terapkan rig transisi masuk & keluar berdurasi `0.35s–0.45s` di setiap cue (baik GSAP `window.OPENER` maupun Remotion `<Sequence>` di Plan 6):
1. **Masuk (Speaker → Motion, `0.00s – 0.40s`):**
   - **Mode `cutaway`:** Efek *optical focus-in* + *camera push/glide* (`scale(1.06) -> scale(1.0)`, `translateY(28px -> 0)`, `filter: blur(6px -> 0px)` — murni optical focus, bukan glow) dengan easing `power3.inOut` / `Easing.inOut(Easing.cubic)`, memberi kesan kamera bergeser dari pembicara ke papan visual.
   - **Mode `overlay_card`:** Kartu meluncur masuk dari zona aman atas/tengah (`top: 16%–48%`) dengan *subtle scale settle* + bayangan netral (aman dari area subtitle bawah `70%–82%`).
2. **Tahan / Hold & Aksi Utama (`0.40s – duration - 0.35s`):**
   - *Slow subtle camera drift* (`scale 1.0 -> 1.025`) agar frame terasa hidup seperti kamera bergerak, bukan slide diam.
3. **Keluar (Motion → Speaker, `0.35s` terakhir):**
   - *Pull-back / glide-out* halus kembali transparan (`opacity 1 -> 0`, `scale 1.025 -> 0.98`) sehingga kembalinya wajah pembicara terasa mulus.
4. **Aturan Visual Ketat (`Absolute Visual Ban`):**
   - Zero neon, zero glow/bloom, zero glassmorphism, zero gradient orbs. Gunakan permukaan bersih (`warm_light`, `clean_dark`, `light_grid`, `dark_grid`) dengan 1 aksen flat dan shadow netral.

### B. Ekspansi 5 Template Baru (Selaras `article-highlights` & `terminal-inserts`)
Semua template memakai font offline yang sudah dibundel (`Syne`, `Space Grotesk`, `Instrument Serif`, `JetBrains Mono`) dan `window.OPENER.seek(t)`:

1. **`article_highlight`** *(dari skill `article-highlights`)*
   - **Kapan dipakai:** Pembicara mengutip berita, riset, laporan, atau aturan baru.
   - **Visual:** Kertas editorial *warm off-white* di atas surface pilihan (`light_grid` / `clean_dark`), label sumber kecil, headline serif, 2–3 baris kutipan, lalu **stabilo fisik kuning/mint kalem (non-neon)** menyapu di belakang kata kunci setelah fokus kamera tenang.
2. **`terminal_insert`** *(dari skill `terminal-inserts`)*
   - **Kapan dipakai:** Pembicara membahas coding, CLI, setup, AI agent, atau otomasi.
   - **Visual:** Jendela terminal charcoal (`#101214` / `#15181B`), border 1px netral, font monospace `JetBrains Mono`, aksen hijau kalem `#4F8F6D` (zero fluorescent `#39FF88`), animasi baris command + output CLI autentik.
3. **`timeline_progress`**
   - **Kapan dipakai:** Perkembangan tahun ke tahun, milestone, atau transisi sebelum → sesudah (`steps`, max 4 node).
4. **`cause_effect`**
   - **Kapan dipakai:** Penjelasan sebab → akibat (`cause_title`, `cause_text`, `arrow_label`, `effect_title`, `effect_text`).
5. **`mini_callout`** (`overlay_card` zona atas/tengah `16%–46%`)
   - **Kapan dipakai:** Angka tunggal, ticker, atau istilah cepat `2.0s–3.5s` tanpa menutupi wajah pembicara dan bebas tabrakan dengan subtitle.

### C. Surface & Theme Parameter
Tambahkan field opsional `theme` pada cue:
- `warm_light` | `clean_dark` | `light_grid` | `dark_grid` (fallback `warm_light` atau `clean_dark` sesuai konteks).

---

## 3. File yang Diubah

| File | Perubahan |
| :--- | :--- |
| `render-service/src/motion-templates.ts` | Tambah transisi kamera masuk/keluar (`cinematic-camera`), 4 surface theme (`warm_light`, `clean_dark`, `light_grid`, `dark_grid`), serta 5 template baru (`article_highlight`, `terminal_insert`, `timeline_progress`, `cause_effect`, `mini_callout`). |
| `backend/hooks/agent_hook.py` | Daftarkan 5 template baru di `MOTION_TEMPLATES`, izinkan 4 `theme` surface, dan sanitasi field baru di `_motion_data()`. |
| `backend/services/marketing_campaign.py` | Prompt Groq Mode 1 menyebut 9 template + field `theme` + payload `data` per template. |
| `render-service/src/motion-templates.test.ts` | Tambah unit test ringan HTML output (verifikasi `escapeHtml`, surface CSS, tidak ada URL eksternal, `window.OPENER.seek` valid). |
| `backend/tests/test_motion_cues.py` | Tambah unit test whitelist template baru & validasi `theme` di `sanitize_motion_cues()`. |
| `scratch/motion-template-stills.ts` *(baru)* | Harness ringan: render 1 still per template untuk inspeksi visual (Chrome headless, tanpa FFmpeg). |

---

## 4. Validasi Ringan Lokal (Tanpa FFmpeg)

```powershell
# 1. Backend whitelist & sanitizer tests (< 1 detik)
pytest backend/tests/test_motion_cues.py -v

# 2. Render-service template HTML, theme, & XSS escape unit tests (< 3 detik)
cd render-service
npm run build
npm test

# 3. Smoke visual: 1 still per template (Chrome headless, ~10 detik)
$env:PUPPETEER_EXECUTABLE_PATH="C:\Program Files\Google\Chrome\Application\chrome.exe"
node --import tsx ../scratch/motion-template-stills.ts   # -> scratch/stills/*.png
```

> **Catatan:** Jangan jalankan render Chromium/FFmpeg penuh di perangkat lokal. Uji visual transisi kamera & komposit final dilakukan di **Google Colab GPU**.

---

## 5. Catatan Implementasi

### A. Rig Kamera Pembicara → Motion (`cameraRigJs()`)

Semua template dibungkus `<div class="rig">`; `.camera` (drift internal template) tetap di dalam, jadi rig dan kamera tidak saling menimpa transform.

| Beat | `cutaway` | `overlay_card` |
| :--- | :--- | :--- |
| Masuk (0.00–0.40s) | *optical focus-in*: `scale 1.04→1`, `y 26→0`, `blur 5px→0`, `power3.inOut` | fade-in `opacity 0→1` (0.35s) — kartu yang meluncur, bukan kamera |
| Tahan | drift halus `scale→1.025` (`sine.inOut`) | `scale→1.02` |
| Keluar (0.35s terakhir) | *pull-back*: `scale→0.98` + `opacity→0` → wajah pembicara kembali mulus | `opacity→0` |

Blur dipakai sebagai **optical focus**, bukan glow. Semua Surface `cutaway` kini memudar ke transparan di detik terakhir → transisi bolak-balik, bukan hard-cut.

### B. 5 Template Baru

| Template | Kapan dipakai | `data` | Catatan visual |
| :--- | :--- | :--- | :--- |
| `article_highlight` | kutipan berita/riset/artikel | `source`, `headline`, `highlight`, `body[]`, `byline` | Kertas warm off-white full-page, hierarki editorial (label → serif headline → body → byline di kaki). Stabilo kuning kalem (`--marker`, opacity .55, skew/rotasi) **di belakang** teks, digambar kiri→kanan via `scaleX` **setelah** fokus tenang (t=0.95s). |
| `terminal_insert` | coding / CLI / setup / agent run | `title`, `command`, `lines[]`, `success`, `word` | Jendela charcoal `#101214`, border 1px netral, mono saja di dalam. Prompt `~ $ ` diketik per karakter, baris `◇ ...`, baris sukses `✓ ...`, kursor `▊` berkedip, aksen hijau kalem `#4F8F6D` (bukan `#39FF88`). |
| `timeline_progress` | milestone / sebelum → sesudah | `kicker`, `steps[]`, `notes[]` | Maks 4 node, garis progress terisi kiri→kanan, node diberi `reached` sesuai posisi garis. |
| `cause_effect` | sebab → akibat | `cause_title`, `cause_text`, `arrow_label`, `effect_title`, `effect_text` | Dua blok + panah vertikal. **Kamera ikut bergerak turun ke efek** — gerak kamera menjelaskan kausalitas. |
| `mini_callout` | satu angka / ticker / istilah cepat | `value`, `label`, `kicker` | Kartu ringkas; di `overlay_card` berada di zona atas (16%) sehingga tidak menutupi wajah pembicara maupun subtitle (70–82%). |

`splitHighlight()` memecah headline berdasarkan frasa **yang benar-benar ada di teks** — tidak ada kata yang dikarang. Kalau frasa tidak cocok, headline ditampilkan polos tanpa stabilo.

### C. Surface & Theme

- Field `theme` kini benar-benar dipakai: `warm_light` · `clean_dark` · `light_grid` · `dark_grid`.
- Tiap surface = 1 aksen flat + netral + shadow netral. Grid surface memakai garis grid halus (`repeating` 96px), bukan color wash.
- Nilai lama `editorial_dark` (dan nilai tak dikenal) → dipetakan ke `clean_dark`. Motifnya: surface lama memakai aksen lime neon `#E4FF4F` + radial gradient, jadi tidak bisa tetap jadi default tanpa melanggar aturan anti-neon.
- Default surface `clean_dark` (netral charcoal, bukan gelap-but-glow).

### D. Anti-Neon (dari skill `motion-graphics` / `terminal-inserts`)

- Radial gradient wash & `::after` vignette **dihapus** dari `.world`.
- Bar `stat_compare` & panel `.panel` → **flat** (tanpa gradient).
- Aksen lime neon `#E4FF4F` → aksen flat per surface (terracotta / burnt orange / muted blue).
- Hijau terminal `#4F8F6D` (bukan `#39FF88`); stabilo `#E4C25C` semi-transparan (bukan fluorescent).
- Nol URL eksternal, nol resource jaringan.

### E. Layout

`.center-col` (flex column, `justify-content:center`) dipakai 5 template baru agar komposisi **vertikal di tengah** frame, bukan mengumpul di atas dengan 50% bawah kosong. Template klasik (4 lama) tidak berubah posisinya. Pada `overlay_card`, `.center-col` memakai `justify-content:flex-start` + `padding-top:16%` → konten di zona atas.

### F. Bug yang ditemukan & diperbaiki saat inspeksi visual

1. **[HIGH] `overlay_card` bocor background**: `stat_compare` & `kinetic_punch` menyisipkan `<div class="world">` sendiri → surface opaque ikut ter-render sehingga PNG `overlay_card` **tidak transparan** (komposit di atas video jadi kotak penuh). Diperbaiki: `.mode-overlay_card .world{background:none}`.
2. **[MEDIUM] `.ce-arrow-line` tak pernah muncul**: `tl.from(el, {scaleY:0})` beranimate dari nilai **saat ini** (CSS sudah `scaleY(0)`) → 0→0. Diganti `fromTo`.
3. **[MINOR] Dot timeline terakhir tidak aligning** dengan ujung garis progress → `.tl-node:last-child` dirata-kanan.

---

## 6. Hasil Verifikasi (Lokal)

| Cek | Perintah | Hasil |
| :--- | :--- | :--- |
| Typecheck | `npm run build` (tsc) | ✅ bersih, exit 0 |
| Unit test render-service | `npm test` | ✅ **25 pass / 0 fail** |
| Unit test motion | `node --import tsx --test src/motion-templates.test.ts` | ✅ **23 pass / 0 fail** |
| Unit test backend | `pytest tests/test_motion_cues.py -q` | ✅ **34 pass** |
| Regression backend | `pytest tests/test_motion_cues.py tests/test_watch_hook.py tests/test_agent_hook.py tests/test_agent_hook_bridge.py tests/test_phase_rerun.py -q` | ✅ **55 pass**, 1 fail = `test_agent_hook.py::test_publish_and_override` (pre-existing, sudah terbukti `git stash`) |
| Inspeksi visual | `node --import tsx ../scratch/motion-template-stills.ts` | ✅ 7 still ter-render & diperiksa (5 template baru + `stat_compare` di surface baru + frame focus-in) |

Test baru (TS): struktur tiap template baru, surface masuk ke halaman, fallback theme, rig kamera (blur focus-in + pull-back), **nol URL eksternal & nol `radial-gradient` di semua template**, penempatan stabilo di belakang frasa, escaping teks terminal.
Test baru (Python): 5 template baru lolos whitelist, whitelist `theme` + fallback, payload `steps`/`notes`/`command`/`lines` tetap utuh.

> **Belum dijalankan (menuju Google Colab):** komposit FFmpeg 1-pass dengan cue baru di atas video asli + review ritme transisi (focus-in → tahan → pull-back) di layar penuh.

---

## 7. Definition of Done

- [x] Transisi masuk (`focus-in` + `camera glide`) & keluar (`pull-back`) aktif mulus di seluruh template `cutaway` dan `overlay_card`.
- [x] Seluruh 5 template baru (`article_highlight`, `terminal_insert`, `timeline_progress`, `cause_effect`, `mini_callout`) + 4 surface theme lolos sanitasi Python & TypeScript.
- [x] Nol neon/glow, nol URL eksternal, semua input teks di-escape `escapeHtml()`.
- [x] Unit test ringan lokal lulus penuh (TS 25 pass, Python 34 pass).
- [x] Inspeksi visual still per template (tiga perbaikan layout ditemukan & diperbaiki).
- [ ] Review ritme transisi + komposit FFmpeg di atas video nyata (ditunda ke Google Colab).
