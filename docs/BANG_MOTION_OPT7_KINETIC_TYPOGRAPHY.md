# Plan Optimasi 7: Kinetic Typography & Talking-Head Rhythm

> **Status:** ✅ **Selesai** (implementasi + verifikasi ringan lokal + inspeksi visual still)  
> **Referensi Skill:** `animation-principles`, `animated-infographic`, `talking-head-b-roll`, `lower-thirds`, `remotion-captions`  
> **Target:** Meningkatkan `kinetic_punch` dan tipografi di seluruh template `bang-motion` agar punya stagger kata/huruf yang ritmis, *visual lead* tepat ketukan bicara, dan zona aman talking-head.

---

## 1. Masalah Saat Ini

1. **Animasi Teks Masih Statis / Muncul Sekaligus:**
   - Di `render-service/src/motion-templates.ts`, teks pada `kinetic_punch` dan judul kartu masih muncul per blok besar, belum memakai *word-by-word* atau *line-by-line stagger* (`6–10 frames` / `~0.18s–0.27s`) dengan satu kurva *enter* yang konsisten.
2. **Belum Ada Pembedaan *Lead Structure* vs *Reveal Punchline*:**
   - Mengacu ke `talking-head-b-roll`, struktur kartu/konteks sebaiknya masuk **~6 frame (~0.20s)** sebelum kata kunci, sedangkan angka/punchline utama meledak tepat pada ketukan kata (`anchor_phrase`).
3. **Lower-Third & Overlay Zona Aman Wajah:**
   - Untuk mode `overlay_card`, belum ada varian **Lower-Third / Speaker Strap** (`lower-thirds`) dan belum ada pemisahan ketat antara zona wajah tengah, zona overlay atas (`15%–42%`), dan zona subtitle bawah (`70%–84%`).

---

## 2. Desain Perubahan

### A. Upgrade `kinetic_punch` dengan Stagger & Typographic Hierarchy
1. **Split-Text Deterministik (Tanpa Plugin Eksternal):**
   - Pecah string `headline` / `punch_words` menjadi span per kata (`word-token`) di `buildMotionCueHtml()`.
   - Animasikan di GSAP timeline (`window.OPENER.seek(t)`) dengan stagger `0.09s–0.14s` antar kata, *mask-reveal* (`translateY(110%) -> 0` di dalam `overflow: hidden`), dan kurva `power3.out` (tanpa bounce berlebihan).
2. **Kontras Tipografi:**
   - Baris konteks kecil (`JetBrains Mono` / `Space Grotesk`, uppercase tracking lebar) → masuk lebih dulu (`t = 0.15s`).
   - Kata kunci utama (`Syne 800` / `Instrument Serif`, ukuran besar) → *mask-reveal* bertahap (`t = 0.25s+`) dengan penekanan warna flat pada kata terakhir/inti (`accent_word`).

### B. Sinkronisasi `lead_in` (`~0.20s` / 6 Frame @ 30fps)
- Di `backend/hooks/agent_hook.py` (`snap_motion_cues_to_transcript`), sesuaikan default `lead_in` dari `0.15s` ke `0.20s` (6 frame @ 30fps, sesuai standar `talking-head-b-roll`), atau izinkan per-cue `lead_in` agar animasi pembuka selesai tepat saat pembicara menyebut kata kunci `anchor_phrase`.

### C. Varian Overlay `speaker_strap` (dari `lower-thirds`)
- Tambahkan template `speaker_strap` (`mode: "overlay_card"` wajib) di posisi aman atas/bawah-tengah tanpa menabrak subtitle (`title`, `subtitle`, `tag`), lengkap dengan animasi wipe masuk & keluar bersih (frame pertama dan terakhir selalu kosong).

---

## 3. File yang Akan Diubah

| File | Perubahan |
| :--- | :--- |
| `render-service/src/motion-templates.ts` | Upgrade `kinetic_punch` ke split-word mask-reveal stagger + tambah template `speaker_strap` (`overlay_card` safe-zone). |
| `backend/hooks/agent_hook.py` | Tambah `speaker_strap` ke `MOTION_TEMPLATES`, dukung `accent_word` di `_motion_data()`, dan tuning default `lead_in = 0.20` di `snap_motion_cues_to_transcript()`. |
| `render-service/src/motion-templates.test.ts` | Tambah unit test ringan untuk memastikan span kata ter-escape aman (`escapeHtml`), jumlah token stagger valid, dan `window.OPENER.seek` tetap deterministik. |
| `backend/tests/test_motion_cues.py` | Update test `snap_motion_cues_to_transcript` untuk `lead_in = 0.20` dan whitelist `speaker_strap`. |
| `backend/services/marketing_campaign.py` | Prompt Groq Mode 1 menyebut `speaker_strap` + payload `accent_word`. |

### Implementasi (selesai 2026-06-14)

| Item | Detail |
| :--- | :--- |
| Split kata | `punchWords(data)` mengembalikan kata dari `punch_words[]` (maks 12) atau `headline` yang dipecah. Tiap kata jadi `<span class="word"><span class="word-in">…</span></span>`, tiap kata di-escape. |
| Mask reveal | `.word` jadi mask (`overflow:hidden`), `.word-in` naik dari `yPercent:110` ke 0, kurva `power3.out`, durasi 0.5s, stagger 0.05–0.11s. Stagger dihitung dari jumlah kata **dan** durasi cue, jadi seluruh reveal selalu selesai sebelum kamera pull-back. |
| Hierarki tipografi | `subline` jadi baris konteks mono uppercase (`t=0.15s`) → garis aksen pendek → headline kata besar (`t=0.25s`). |
| Kata inti | `accent_word` hanya honoured kalau kata itu benar-benar ada di headline (dicek Python **dan** TypeScript, tidak ada kata karangan). Penekanan pakai **garis bawah aksen**, bukan warna teks: blok aksen hasil *sweep* menimpa headline, jadi teks aksen akan hilang di balik sapuan itu. |
| `speaker_strap` | Template baru (11th), `mode` **dipaksa** `overlay_card` di kedua sanitiser. Isi: `title`, `subtitle`, `tag`. Zona atas (di dalam `.safe`), wipe masuk `scaleX` + fade isi, dan frame pertama/terakhir kosong lewat rig kamera. |
| `lead_in` | Default `MOTION_CUE_LEAD_IN = 0.20` (6 frame @ 30fps). Cue boleh membawa `lead_in` sendiri (0.0–1.0); nilai rusak diabaikan dan kembali ke default. |
| Groq Mode 1 | Prompt menyebut `speaker_strap` ("always overlay_card") dan `accent_word` untuk `kinetic_punch`. |

### Temuan dari inspeksi visual still

1. **[HIGH]** Garis aksen lama (`.streak`, `position:absolute; top:34%`) memotong baris konteks seperti *strikethrough* → dipindah jadi elemen flow di antara konteks dan headline.
2. **[MEDIUM]** Sapuan penanda aksen meninggalkan blok oranye di tepi kanan frame pada keadaan akhir → penanda kini fade out (1.0s) setelah sapuan selesai, dan tween wobble yang hanya menggerakkan elemen di luar frame dihapus.

---

## 4. Validasi Ringan Lokal (Tanpa Chromium / FFmpeg)

```powershell
# 1. Backend unit tests (< 1 detik)
pytest backend/tests/test_motion_cues.py -v

# 2. Render-service typecheck + HTML/JS unit tests (< 3 detik, tanpa Chromium)
cd render-service
npm run build
npm test
```

> **Catatan:** Jangan jalankan render PNG/Chromium di laptop lokal. Uji visual ritme stagger & sinkronisasi suara dilakukan di **Google Colab GPU**.

---

## 5. Definition of Done

- [x] `kinetic_punch` merender word-stagger mask-reveal deterministik yang dikontrol `window.OPENER.seek(t)`.
- [x] `speaker_strap` lolos sanitasi Python & TypeScript di zona aman `overlay_card`.
- [x] `snap_motion_cues_to_transcript()` menyinkronkan dengan `lead_in = 0.20s`.
- [x] Semua unit test ringan lokal lulus (TS 37 pass, Python 43 pass + 64 pass regresi dengan 1 kegagalan lama yang sudah terbukti pre-existing).
- [x] Inspeksi visual still per template: 2 bug layout ditemukan & diperbaiki.
- [ ] Review ritme stagger + sinkronisasi suara di atas video nyata (ditunda ke Google Colab).
