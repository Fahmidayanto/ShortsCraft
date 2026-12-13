# Plan Optimasi 8: Kinetic Typography Polish, Font Balance & Auto-Fit

> **Status:** ✅ **Selesai** (implementasi + verifikasi ringan lokal + inspeksi visual still)  
> **Referensi Skill:** `remotion-video-creation/rules/fonts.md`, `measuring-text.md`, `text-animations.md`, `motion-art-direction`  
> **Target:** Memperbaiki proporsi huruf `kinetic_punch` pada teks Bahasa Indonesia (mengganti `Syne` yang huruf `A`-nya terlalu lebar), mengaktifkan auto-scale ukuran teks agar kalimat panjang tetap proporsional, menampilkan `kicker` sebagai fallback `subline`, dan mengganti `underline` aksen menjadi highlight warna flat yang bersih.

---

## 1. Masalah yang Ditemukan (Dari Hasil Render Uji Job `111ef9a3`)

1. **Proporsi Huruf Tidak Seimbang (`Syne 800`):**
   - `.punch` di `render-service/src/motion-templates.ts` memakai `'Syne'` (`font-weight: 800`, `168px`). Pada teks Bahasa Indonesia dengan banyak huruf kapital `A` (mis. `TANPA JAKETMU KAMU SIAPA?`), huruf `A` di Syne jauh lebih lebar daripada `N, P, K, M, U`, sehingga tipografi tampak jomplang.
2. **Ukuran Teks Statis (`168px`) untuk Semua Panjang Kalimat:**
   - Kalimat 4+ kata membengkak menjadi 4 baris tinggi dan hampir menyentuh batas bawah layar, alih-alih menyesuaikan ukuran (*measuring-text* / *fit-to-box*).
3. **Aksen Kata Terlihat Seperti Garis Bawah Baris:**
   - `.punch .word-in.is-accent` saat ini memakai `text-decoration: underline; text-decoration-color: var(--accent)`, yang pada kata di baris terakhir tampak seperti garis pemisah penuh.
4. **Field `kicker` Tidak Muncul di `kinetic_punch`:**
   - `punchMarkup()` hanya membaca `data.subline`, sehingga cue yang mengirim `data.kicker` (seperti template lain) tidak menampilkan teks konteks kecil di atas headline.

---

## 2. Desain Perubahan

### A. Ganti Font Display `kinetic_punch` ke `Space Grotesk 700`
- Di `PUNCH_CSS` (`render-service/src/motion-templates.ts`), ubah `font-family` `.punch` dari `'Syne'` ke `'Space Grotesk', system-ui, sans-serif` dengan `font-weight: 700` (sudah ter-bundle offline di `render-service/assets/fonts/SpaceGrotesk-700.woff2`) dan `letter-spacing: -0.025em`, `line-height: 1.02`.
- *(Opsional untuk `.display` / `.heading` / `.strap-title`)*: Pertimbangkan tetap memakai `Space Grotesk 700` pada teks multi-kata agar konsisten, atau simpan `Syne` hanya untuk angka/ticker singkat jika dibutuhkan.

### B. Auto-Fit Ukuran Font Berdasarkan Panjang Kalimat
- Tambahkan helper deterministik `punchFontSizePx(words: string[]): number` di `render-service/src/motion-templates.ts`:
  - `1–2` kata & `<= 12` karakter → `164px`
  - `3` kata atau `<= 20` karakter → `136px`
  - `4+` kata atau `<= 32` karakter → `112px`
  - `> 32` karakter → `92px`
- Suntikkan ukuran tersebut via inline style `--punch-size: ${size}px` pada `<h1 class="punch">` dan gunakan `font-size: var(--punch-size, 136px)` di CSS agar selalu muat rapi di `1080x1920` tanpa overflow.

### C. Perbaiki Highlight `is-accent` & Dukungan `kicker || subline`
1. **Highlight Kata Kunci:**
   - Di `PUNCH_CSS`, ubah `.punch .word-in.is-accent` dari `text-decoration: underline` menjadi warna aksen flat kontras (`color: var(--accent)`) agar kata kunci langsung menonjol tanpa membuat garis bawah penuh.
   - Pastikan `.marker` (sweep background) tetap memakai opacity rendah atau border/strip halus di belakang tanpa menabrak keterbacaan `color: var(--accent)` (atau buat `.marker` memakai `var(--panel)`/`rgba` netral agar teks aksen tetap kontras di atas `warm_light`, `clean_dark`, `light_grid`, dan `dark_grid`).
2. **Konteks Atas (`subline || kicker`):**
   - Di `punchMarkup(data)`, baca `text(data, "subline", "") || text(data, "kicker", "")` sehingga baik `subline` maupun `kicker` tampil di `.punch-context`.

---

## 3. File yang Akan Diubah

| File | Perubahan |
| :--- | :--- |
| `render-service/src/motion-templates.ts` | Ganti font `.punch` ke `Space Grotesk 700`, tambah `punchFontSizePx()` auto-fit, ubah `.is-accent` ke `color: var(--accent)` (bebas underline), dan fallback `subline \|\| kicker` di `punchMarkup()`. |
| `render-service/src/motion-templates.test.ts` | Tambah unit test ringan untuk `punchFontSizePx()`, render `kicker` di `kinetic_punch`, tidak adanya `'Syne'` pada `.punch`, dan kelas `.is-accent` terpasang benar. |

### Implementasi (selesai 2026-06-14)

| Item | Detail |
| :--- | :--- |
| Auto-fit | `punchFontSizePx(words)` deterministik: **`>32 char` → 92px** (dicek lebih dulu) · `≤2 kata & ≤12 char` → 164px · `3 kata atau ≤20 char` → 136px · sisanya (4+ kata, 21–32 char) → 112px. Ukuran disuntik lewat `--punch-size` pada `<h1 class="punch">`, CSS memakai `font-size:var(--punch-size,136px)`. |
| Font display | `.punch` (dan teks display multi-kata lain: `.heading`, `.ce-title`, `.strap-title`) memakai `Space Grotesk 700` — huruf `A` tidak lagi jomplang di teks Indonesia. `Syne 800` tetap dipakai untuk display satu kata/angka: `.display`, `.big`, `.mini-value`, `.tl-label`. |
| Aksen | `.punch .word-in.is-accent` → `color:var(--accent)` (bukan `text-decoration:underline`). Kontras kata aksen di atas surface: `clean_dark` 4.9:1, `warm_light` ±7:1, `light_grid`/`dark_grid` ≥8:1 (text besar, ambang 3:1). |
| Sapuan penanda | `.marker` berubah dari blok aksen terisi jadi **outline** aksen 4px (`background:none;border:4px solid var(--accent)`). Isian aksen akan menelan kata yang sekarang memakai warna aksen, jadi isian dihapus; sapuan tetap terbaca lewat garis tepinya. |
| Konteks atas | `punchMarkup()` membaca `subline \|\| kicker`, jadi cue yang mengirim `kicker` (seperti template lain) tetap menampilkan baris konteks. `subline` menang kalau keduanya ada. |

### Perbaikan Bug (Dead Code `punchFontSizePx`)

Tangga versi pertama menaruh `count >= 4 || chars <= 32` di atas `return 92`, sehingga cabang 92px hanya terjangkau untuk 1–2 kata: kalimat panjang dengan banyak kata pendek (`TANPA JAKETMU KAMU BISA APAKAH INI GILA?`, 7 kata / 40 char) tetap dapat 112px dan jadi 4 baris tinggi. Sekarang `chars > 32` dicek **lebih dulu**, jadi 92px jadi lantai untuk kalimat panjang. Test baru: 7 kata / 40 char → 92px, dan 4 kata versi pendeknya tetap 112px. Verifikasi visual: 7 kata / 40 char → 3 baris, tidak overflow.

### Verifikasi visual

Still `TANPA JAKETMU KAMU SIAPA?` (4 kata, 22 char → 112px, 2 baris) dirender di `clean_dark` dan `warm_light`: proporsi huruf seimbang, kata aksen terbaca di dua surface, baris konteks dari `kicker` tampil. Font `Space Grotesk 700` sudah ter-bundle offline (`render-service/assets/fonts/SpaceGrotesk-700.woff2`, `@font-face` weight 700 di `motion-renderer.ts`).

---

## 4. Validasi Ringan Lokal (Tanpa Chromium / FFmpeg)

```powershell
# Typecheck + unit test string/layout helper (< 3 detik, tanpa launch browser)
cd render-service
npm run build
node --import tsx --test src/motion-templates.test.ts
```

> **Catatan:** Uji visual frame aktual dilakukan di **Google Colab GPU** setelah push dan `npm run build` di `render-service`.

---

## 5. Definition of Done

- [x] `.punch` memakai `Space Grotesk 700` dengan proporsi huruf seimbang di teks Bahasa Indonesia.
- [x] Ukuran font `.punch` menyesuaikan panjang kalimat (`92px–164px`) tanpa overflow vertikal/horizontal.
- [x] `kicker` dan `subline` keduanya tampil di `.punch-context`.
- [x] `accent_word` tampil dengan warna aksen flat yang kontras, bukan garis bawah tebal.
- [x] `npm run build` dan `motion-templates.test.ts` lulus penuh (41 pass, 0 fail).
- [ ] Uji frame aktual di atas video nyata (ditunda ke Google Colab).
