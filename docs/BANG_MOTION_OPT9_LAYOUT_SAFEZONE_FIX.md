# Plan Optimasi 9: Perbaikan Layout Safe-Zone, Font Balance & Auto-Fit `stat_compare` / `checklist_steps`

> **Status:** ✅ **Selesai** (implementasi + verifikasi ringan lokal + inspeksi visual still)  
> **Referensi Skill:** `remotion-video-creation/rules/measuring-text.md`, `fonts.md`, `animated-infographic`, `motion-art-direction`, `talking-head-b-roll`  
> **Target:** Mengatasi teks `stat_compare` yang terpotong ke kanan (`AI AGE`), mengganti sisa font `.display` dari `Syne` ke `Space Grotesk 700`, menjauhkan area `stat_compare` dari zona subtitle (`70%–86%`), dan memusatkan panel `checklist_steps` saat mode `cutaway`.

---

## 1. Masalah Visual yang Ditemukan (Hasil Render Uji Job `1482ba30`)

1. **Sisa Font `Syne 800` pada `.display` (`stat_compare`, `quote_callout`):**
   - Di `BASE_CSS` (`render-service/src/motion-templates.ts`), `.display` masih memakai `'Syne'` (`font-weight: 800`), sehingga kata `MANUAL` dan `AI AGENT` memiliki huruf `A` ekstra lebar dan tidak seragam.
2. **Overflow Horizontal & Potong Kanan pada `.col-value` (`stat_compare`):**
   - `.col-value` dipatok `132px` untuk semua nilai, dan `.col` belum memiliki `min-width: 0; overflow-wrap: break-word;`. Nilai teks seperti `"AI AGENT"` melebihi lebar kolom dan terpotong menjadi `"AI AGE"`.
   - Selain itu, pada nilai non-angka (teks vs teks), tinggi bar `.fill` jatuh ke minimum `18%` dengan warna hitam netral, sehingga kotak bar tampak hampir kosong.
3. **Tabrakan Zona Subtitle Bawah (`70%–86%`) di `stat_compare`:**
   - `.compare` di `top: 34%` ditambah `.bar { height: 520px }` mendorong `.col-label` dan `.col-value` hingga ke `~82%` layar, bertumpuk langsung dengan layer subtitle PNG di bawah (`2020`).
4. **Panel `checklist_steps` Menempel di Atas pada Mode `cutaway`:**
   - `checklistMarkup()` memakai `<div class="safe">`, tetapi `BASE_CSS` hanya mengatur `.mode-overlay_card .safe` (`top: 18%`). Pada `.mode-cutaway`, `.safe` tidak di-center secara vertikal sehingga bagian bawah layar tampak kosong.

---

## 2. Desain Perubahan

### A. Konsistensi Font (`fonts.md` + `motion-art-direction`)
- Di `BASE_CSS` (`render-service/src/motion-templates.ts`), ganti `.display` dari `'Syne', system-ui, sans-serif` (`weight: 800`) menjadi `'Space Grotesk', system-ui, sans-serif` (`weight: 700`, `line-height: 1.0`, `letter-spacing: -0.025em`) agar seluruh template memakai tipografi yang seragam dan proporsional.

### B. Auto-Fit Ukuran Nilai `stat_compare` (`measuring-text.md`)
- Tambahkan helper deterministik `statValueFontSizePx(raw: string): number`:
  - `<= 4` karakter (mis. `-8%`, `+42%`, `2.5x`) → `124px`
  - `5–7` karakter (mis. `MANUAL`, `$120K`) → `92px`
  - `8–11` karakter (mis. `AI AGENT`) → `72px`
  - `> 11` karakter → `58px`
- Suntikkan via `--val-size: ${size}px` pada `.col-value`, gunakan `font-size: var(--val-size, 96px); line-height: 1.02; overflow-wrap: anywhere;` dan tambahkan `min-width: 0` pada `.col` agar flex child tidak pernah melebar melewati kolomnya.
- Untuk perbandingan non-angka (kedua nilai memiliki `num === 0` dan bukan angka murni), beri tinggi bar proporsional yang tetap jelas (mis. kiri `42%` netral, kanan `78%` aksen `--accent`) alih-alih `18%` polos, sehingga visual bar tetap komunikatif.

### C. Zona Aman Subtitle di `stat_compare` (`talking-head-b-roll`)
- Naikkan posisi `.compare` dan ringkas tinggi `.bar`:
  - `.compare`: `top: 23%` (dari `34%`), `gap: 44px`
  - `.bar`: `height: 360px` (dari `520px`)
  - `.stamp`: `top: 13%` (dari `20%`)
  - `.foot`: `bottom: 24%` (atau di bawah `.compare` sekitar `top: 66%`) agar **seluruh konten `stat_compare` selesai di atas `~68%` tinggi layar**, menyisakan zona aman bersih untuk subtitle (`72%–88%`).

### D. Centering `checklist_steps` & `.safe` untuk Mode `cutaway`
- Di `BASE_CSS`, tambahkan aturan untuk `.mode-cutaway .safe`:
  ```css
  .mode-cutaway .safe{position:absolute;inset:0;padding:120px 84px 260px;
    display:flex;align-items:center;justify-content:center}
  .mode-cutaway .safe .panel{width:100%}
  ```
- Dengan `padding-bottom: 260px` (~13.5% bawah) dan `justify-content: center`, panel `checklist_steps` di `cutaway` berada seimbang di tengah-atas, bebas tabrakan dengan subtitle bawah, sementara di `mode-overlay_card` tetap menggunakan zona atas `.mode-overlay_card .safe`.

---

## 3. File yang Akan Diubah

| File | Perubahan |
| :--- | :--- |
| `render-service/src/motion-templates.ts` | Ganti `.display` ke `Space Grotesk 700`, tambah `statValueFontSizePx()`, tambah `min-width: 0` + `--val-size` di `STAT_COMPARE_CSS`, naikkan `.compare`/`.bar` agar aman dari zona subtitle, perbaiki bar fallback non-angka, dan center `.mode-cutaway .safe`. |
| `render-service/src/motion-templates.test.ts` | Tambah unit test ringan untuk `statValueFontSizePx()`, cek `.display` memakai `Space Grotesk`, cek `.mode-cutaway .safe` ada di CSS, dan `stat_compare` non-angka tetap menghasilkan tinggi bar proporsional. |

### Implementasi (selesai 2026-06-14)

| Item | Detail |
| :--- | :--- |
| Font | `.display` → `Space Grotesk 700` (`line-height:1`, `letter-spacing:-.025em`). `Syne 800` tetap dipakai hanya untuk display satu kata/angka (`.big`, `.mini-value`, `.tl-label`). |
| Auto-fit nilai | `statValueFontSizePx(raw)`: `≤4 char` → 124px · `5–7` → 92px · `8–11` → 72px · `>11` → 58px. Disuntik via `--val-size` pada `.col-value`; CSS memakai `font-size:var(--val-size,124px)`, `line-height:1.02`, `overflow-wrap:anywhere`, dan `.col{min-width:0}` supaya flex child tidak melebar. |
| Bar non-angka | Dua nilai tanpa digit → tinggi bar `42%` (netral) dan `78%` (`--accent`), bukan `18%` polos. `tone()` kini recognising `accent`. Nilai numerik tetap memakai perbandingan magnitudo relatif terhadap puncak. |
| Zona aman | `.compare` `top:23%` + `gap:44px`, `.bar` `height:360px`, `.stamp` `top:13%`, `.foot` `bottom:32%`. Semua konten `stat_compare` berakhir di ~68% tinggi layar, zona subtitle `72%–88%` bersih. (Rencana menyebut `bottom:24%` untuk `.foot`, tapi itu menempatkan kaki konten di 76% — di dalam zona subtitle; jadi dipakai `bottom:32%` agar tujuan "seluruh konten di atas ~68%" benar-benar tercapai.) |
| Centering | `.mode-cutaway .safe{position:absolute;inset:0;padding:120px 84px 260px;display:flex;align-items:center;justify-content:center}` + `.mode-cutaway .safe .panel{width:100%}`. `.quote-card` dikecualikan (`width:auto`) karena posisinya absolut sendiri. |

### Temuan dari inspeksi visual still

1. **[MEDIUM]** Panel `quote_callout` memakai `.safe` yang sama, jadi ikut ikut menyempit → teks konteks jadi 2 baris dan **bertabrakan dengan progress bar** di dalam kartu. Progress bar diturunkan ke `bottom:28px` (masih di zona padding) dan `.quote-line` dapat `margin-bottom:44px` supaya teks selalu bebas dari garis.

---

## 4. Validasi Ringan Lokal (Tanpa Chromium / FFmpeg)

```powershell
# Typecheck + unit test layout & CSS helper (< 3 detik, tanpa spawn Chromium/FFmpeg)
cd render-service
npm run build
node --import tsx --test src/motion-templates.test.ts
```

> **Catatan:** Verifikasi visual frame nyata dilakukan di **Google Colab GPU** setelah push & rebuild `render-service`.

---

## 5. Definition of Done

- [x] `.display` memakai `Space Grotesk 700` tanpa sisa `Syne` yang membuat huruf `A` jomplang.
- [x] Nilai teks panjang pada `stat_compare` (mis. `"AI AGENT"`) mengecil otomatis dan tidak terpotong di tepi kanan.
- [x] Posisi `.compare` + `.col-value` berada di atas `70%` tinggi layar sehingga tidak menabrak subtitle PNG.
- [x] `checklist_steps` pada mode `cutaway` tampil seimbang di tengah-atas, tidak menempel di ujung atas.
- [x] `npm run build` dan `motion-templates.test.ts` lulus penuh (46 pass, 0 fail).
- [ ] Verifikasi visual frame nyata di atas video (ditunda ke Google Colab).
