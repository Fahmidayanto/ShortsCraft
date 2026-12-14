# Plan Optimasi 10: Variasi Cue, Ikon/Emoji SVG, Personality Gerak & Aturan Pemilihan Cue

> **Status:** Executed (kode sisi backend + render-service selesai, validasi lokal lulus; verifikasi visual 1 klip di Colab masih terjadwal)
> **Referensi skill:** `talking-head-b-roll`, `motion-art-direction`, `animation-principles`, `animated-infographic`, `chart-animation`, `lower-thirds`, `article-highlights`, `remotion-video-creation/rules/{lottie,transitions,charts,gifs,timing}.md`
> **Target:** Membuat motion graphics tidak kaku dan tidak monoton: AI memilih cue berdasarkan aturan ritme yang jelas, setiap cue punya variasi gerak, ada ikon/emoji yang tampil aman di Colab, dan tersedia template tambahan.

---

## 1. Masalah Saat Ini

| # | Temuan | Lokasi |
| :-- | :-- | :-- |
| 1 | Prompt hanya memberi daftar template, tanpa panduan kapan memakai apa dan tanpa aturan ritme. | `backend/services/marketing_campaign.py` (`MOTION_CUE_PROMPT`) |
| 2 | Tidak ada pencegahan template yang sama berulang (`kinetic_punch` tiga kali berturut-turut lolos sanitizer). | `backend/hooks/agent_hook.py`, `render-service/src/motion-templates.ts` (`sanitize*`) |
| 3 | Semua template memakai satu gaya masuk/keluar yang sama (fokus masuk, kamera bergeser pelan, mundur). | `render-service/src/motion-templates.ts` (rig kamera + `TEMPLATE_TIMELINE`) |
| 4 | Tidak ada ikon/emoji. Font emoji tidak dibundel, jadi karakter emoji di Chromium Linux (Colab) berisiko tampil sebagai kotak kosong. | `render-service/assets/fonts/` hanya 5 file `.woff2` |
| 5 | Pilihan template belum mencakup data visual (donut/progress), angka besar tunggal, grid ikon, lower third, atau reaksi singkat. | `MOTION_TEMPLATES` (10 + `custom_html`) |

---

## 2. Prinsip Desain

1. **Satu bahasa gerak per klip.** Mengikuti `motion-art-direction`: variasi boleh pada arah dan template, bukan pada easing family. Personality dipilih sekali per klip, lalu dipakai ulang.
2. **Semua deterministik.** Setiap animasi dihitung dari `window.OPENER.seek(t)`. Tidak ada animasi berbasis waktu nyata, tidak ada CDN, tidak ada font/asset eksternal.
3. **Anti-neon tetap berlaku.** Tidak ada glow, bloom, gradient orb, atau glassmorphism. Aksen satu warna datar per surface.
4. **Gagal aman.** Field baru yang tidak dikenal diabaikan atau diganti default, cue tetap tampil. Aturan lama (durasi, gap, tail guard, cap) tidak berubah.
5. **Validasi lokal ringan.** Hanya unit test string/CSS/sanitizer. Tidak ada Chromium/FFmpeg di laptop lokal.

---

## 3. Desain Perubahan

### A. Aturan Pemilihan Cue (prompt Mode 1 dan panduan kurasi Mode 2)

Mengikuti `talking-head-b-roll`, setiap momen ucapan dibagi menjadi tiga perlakuan: **A pembicara saja**, **B overlay**, **C cutaway**.

Tabel pemetaan isi kalimat ke template (masuk ke `MOTION_CUE_PROMPT`):

| Isi kalimat | Template utama | Alternatif |
| :-- | :-- | :-- |
| Dua angka dibandingkan | `stat_compare` | `bar_compare` (lihat poin D) |
| Satu angka/persentase penting | `big_number` | `mini_callout` |
| Langkah/tips berurutan | `checklist_steps` | `timeline_progress` |
| Sebab lalu akibat | `cause_effect` | `kinetic_punch` |
| Kutipan/pernyataan tegas | `quote_callout` | `kinetic_punch` |
| Istilah/definisi singkat | `mini_callout` | `icon_grid` |
| Kutipan berita/riset | `article_highlight` | `quote_callout` |
| Teknis/CLI/AI/tools | `terminal_insert` | `checklist_steps` |
| Perkenalan nama pembicara | `speaker_strap` | `lower_third` |
| Reaksi/emosi singkat | `reaction_burst` | `kinetic_punch` |

Aturan ritme yang ditulis eksplisit di prompt:
1. Awal klip (3.5 detik pertama) dan akhir klip (1.5 detik terakhir) pembicara saja.
2. Dilarang dua cue berurutan dengan `template` sama; dilarang tiga cue berurutan dengan `mode` sama.
3. Campur `cutaway` dan `overlay_card`. Maksimal separuh dari total cue boleh `cutaway`.
4. Tidak semua kalimat butuh cue. Pilih momen yang ada angka, daftar, kontras, kutipan, atau istilah baru.
5. Angka dan nama hanya yang benar-benar diucapkan (aturan lama).

### B. Penegak Variasi Deterministik di Sanitizer

Fungsi baru `diversify_motion_cues(cues)` (Python) dan `diversifyMotionCues(cues)` (TypeScript), dipanggil setelah `sanitize`:
- Jika dua cue berurutan memakai `template` sama, cue kedua dipertahankan tetapi `entrance` diputar ke varian berikutnya (bukan dibuang), supaya gerakan tetap beda.
- Jika tiga cue berurutan memakai `mode` sama, cue ketiga tidak diubah (jangan memindahkan layout tanpa sepengetahuan AI); hanya dicatat di log sebagai peringatan.
- `entrance` yang tidak diisi diberi default berputar berdasarkan indeks cue, jadi hasil sama di setiap render.

### C. Personality dan Variasi Gerak

Field baru di cue:

| Field | Nilai | Default |
| :-- | :-- | :-- |
| `personality` | `calm`, `firm`, `energetic` | `firm` |
| `entrance` | `rise`, `slide_left`, `slide_right`, `scale_pop`, `mask_wipe` | berputar per indeks |
| `exit` | `pull_back`, `fade`, `slide_out` | `pull_back` |

Pemetaan `personality` (diambil dari tabel di `motion-art-direction`, disesuaikan ke satuan detik GSAP):

| Personality | Durasi masuk | Easing | Overshoot | Stagger |
| :-- | :-- | :-- | :-- | :-- |
| `calm` | 0.55 s | `power2.out` | 0% | 0.14 s |
| `firm` | 0.45 s | `power3.out` | 0% | 0.10 s |
| `energetic` | 0.30 s | `back.out(1.2)` | ~10% | 0.07 s |

Implementasi: `TEMPLATE_TIMELINE` yang sekarang menulis angka durasi/ease langsung diganti dengan variabel `MOTION.in`, `MOTION.ease`, `MOTION.stagger` yang diisi dari `personality`. `entrance` menentukan `from`-state rig (`y`, `x`, `scale`, `clip-path`). Semua tetap lewat `tl` yang di-seek, jadi deterministik.

### D. Ikon dan Emoji Sebagai SVG Offline

Karena font emoji tidak dibundel, jalur utama adalah **pustaka ikon SVG inline**, bukan karakter emoji.

1. File baru `render-service/src/motion-icons.ts`: map `iconId -> path SVG` (stroke datar, `currentColor`, viewBox 24x24).
2. Set awal 24 ikon: `money`, `chart_up`, `chart_down`, `warning`, `check`, `cross`, `brain`, `clock`, `person`, `people`, `target`, `bulb`, `lock`, `rocket`, `fire`, `heart`, `question`, `star`, `arrow_right`, `calendar`, `book`, `bank`, `phone`, `globe`.
3. Alias emoji: `emoji` pada data cue dipetakan ke ikon (contoh `"💰"` ke `money`, `"📈"` ke `chart_up`, `"⚠️"` ke `warning`, `"🔥"` ke `fire`, `"🧠"` ke `brain`). Emoji di luar daftar diabaikan (cue tetap tampil tanpa ikon).
4. Field baru: `data.icon` (id) atau `data.emoji` (karakter). Template yang mendukung: `mini_callout`, `kinetic_punch`, `checklist_steps` (ikon per baris via `data.icons[]`), `icon_grid`, `reaction_burst`, `speaker_strap`.
5. Animasi ikon: muncul dengan pop kecil (`scale 0.8 -> 1`), atau digambar bertahap lewat `stroke-dashoffset` (selaras `animated-infographic`).
6. Opsi lanjutan (tidak wajib di OPT10): pack Lottie lokal lewat `@remotion/lottie` bila nanti ada kebutuhan ilustrasi yang lebih kaya.

### E. Template Baru

| Template | Fungsi | Data | Mode |
| :-- | :-- | :-- | :-- |
| `big_number` | Satu angka besar dengan hitung naik dan label | `value`, `label`, `icon` | cutaway/overlay |
| `donut_progress` | Persentase dalam lingkaran yang terisi | `percent`, `label`, `sub` | cutaway |
| `bar_compare` | Perbandingan 2-4 batang berlabel | `items[{label,value}]` | cutaway |
| `icon_grid` | Grid 2x2 atau 3x2 ikon dengan label | `items[{icon,label}]` | cutaway |
| `reaction_burst` | Kata/ikon reaksi singkat | `text`, `icon` | overlay |
| `lower_third` | Strap nama/jabatan gaya broadcast, selalu overlay | `title`, `subtitle`, `tag` | overlay |

Semua memakai aturan zona aman yang sama dengan CSS: area `overlay_card` `18%–62%` (`.mode-overlay_card .safe` = `top:18%; bottom:38%`), konten cutaway ter-center berakhir di atas `~65%` (`stat_compare` sampai `~68%`, lihat OPT9), dan subtitle duduk di band `68%–84%` dengan zona ASS `72%–88%` bebas. Teks panjang memakai tangga ukuran seperti `punchFontSizePx()`.

### F. Transisi Antar-Cue

Mengikuti `remotion-video-creation/rules/transitions.md` (wipe, slide, push). Pada cue `cutaway`, `entrance` juga menentukan arah bukaan layar penuh (`mask_wipe` dari kiri/bawah, `slide_*` untuk geser). Tidak ada perubahan pada FFmpeg compositing.

---

## 4. File yang Akan Diubah

| File | Perubahan |
| :-- | :-- |
| `backend/services/marketing_campaign.py` | `MOTION_CUE_PROMPT`: tabel pemetaan isi-ke-template, aturan ritme, field `personality`/`entrance`/`icon`/`emoji`, daftar template baru. |
| `backend/hooks/agent_hook.py` | Whitelist template baru, validasi `personality`/`entrance`/`exit`/`icon`/`emoji`, `diversify_motion_cues()`. |
| `render-service/src/motion-icons.ts` | **Baru.** Pustaka ikon SVG inline + alias emoji. |
| `render-service/src/motion-templates.ts` | Variabel gerak berbasis `personality`, `entrance`/`exit`, markup + CSS + timeline 6 template baru, dukungan ikon di template existing, `diversifyMotionCues()`. |
| `render-service/src/motion-templates.test.ts` | Test ikon, alias emoji, personality, entrance, template baru, anti-neon, tanpa URL eksternal. |
| `backend/tests/test_motion_cues.py` | Test whitelist baru, `diversify_motion_cues()`, emoji tak dikenal diabaikan. |
| `docs/BANG_MOTION_INTEGRATION_PLAN.md` | Catat field dan template baru. |

---

## 5. Urutan Pengerjaan (Bertahap, Bisa Dihentikan Kapan Saja)

1. **Tahap 1, aturan pilih cue (risiko rendah):** poin A dan B. Hanya prompt, sanitizer, dan test.
2. **Tahap 2, variasi gerak:** poin C dan F (`personality`, `entrance`, `exit`).
3. **Tahap 3, ikon:** poin D (`motion-icons.ts`, `icon`/`emoji`, dukungan di template existing).
4. **Tahap 4, template baru:** poin E, satu per satu, tiap template punya test sendiri.

---

## 6. Validasi Ringan Lokal (Tanpa Chromium / FFmpeg)

```powershell
# Backend: sanitizer, whitelist, diversify, prompt (< 2 detik)
python -m pytest backend/tests/test_motion_cues.py -v

# Render-service: typecheck + test markup/CSS/ikon (< 5 detik, tanpa browser)
cd render-service
npm run build
node --import tsx --test src/motion-templates.test.ts
```

Catatan: verifikasi visual (posisi, potongan teks, kontras ikon, ritme antar-cue) dilakukan di Google Colab dengan 1 klip uji berisi 4-5 cue campuran, setelah push dan rebuild `render-service`.

---

## 7. Risiko dan Mitigasi

| Risiko | Mitigasi |
| :-- | :-- |
| Emoji tampil sebagai kotak kosong di Chromium Linux | Tidak memakai karakter emoji langsung; hanya alias ke SVG yang dibundel. |
| Prompt terlalu panjang untuk fallback model | Tabel pemetaan dibuat ringkas; budget token fallback sudah dinaikkan saat `motion_cues` aktif. |
| AI memberi `personality`/`entrance` yang tidak valid | Nilai tidak dikenal diganti default, cue tidak dibuang. |
| Animasi `energetic` terasa berlebihan | Overshoot dibatasi ~10% dan hanya aktif bila dipilih; default tetap `firm`. |
| Template baru menabrak subtitle | Aturan zona aman dicek lewat test CSS dan diverifikasi visual di Colab. |

---

## 8. Definition of Done

- [x] Prompt Mode 1 memuat tabel pemetaan isi-ke-template dan aturan ritme; Mode 2 mengikuti aturan yang sama.
- [x] `diversify_motion_cues()` (Python) dan `diversifyMotionCues()` (TypeScript) menghasilkan keluaran identik untuk input yang sama.
- [x] `personality`, `entrance`, `exit` tervalidasi dan dipakai oleh timeline GSAP; nilai tak dikenal jatuh ke default.
- [x] Minimal 24 ikon SVG dan alias emoji berfungsi; emoji di luar daftar diabaikan tanpa error.
- [x] 6 template baru lolos sanitizer Python dan TypeScript, tanpa URL eksternal dan tanpa efek glow/neon.
- [x] `python -m pytest backend/tests/test_motion_cues.py` dan `npm run build` + `node --import tsx --test src/motion-templates.test.ts` lulus.
- [ ] 1 klip uji di Colab dengan 4-5 cue campuran terlihat bervariasi dan tidak menabrak subtitle. (menunggu push + rebuild `render-service` di Colab)

---

## 9. Catatan Eksekusi

### Bentuk Payload yang Disepakati

Kedua sisi menulis bentuk yang sama, supaya sanitasi ganda (Python lalu TypeScript) tidak mengubah apa pun:

| Field | Bentuk | Nilai |
| :-- | :-- | :-- |
| `personality` | selalu ada | `calm` / `firm` / `energetic`, default `firm` |
| `exit` | selalu ada | `pull_back` / `fade` / `slide_out`, default `pull_back` |
| `entrance` | selalu ada setelah diversify | `rise` / `slide_left` / `slide_right` / `scale_pop` / `mask_wipe`; default berputar per indeks |
| `icon`, `emoji` | opsional | id ikon (24) atau karakter emoji; tak dikenal dibuang |
| `icons` | opsional | maksimal 6 id ikon |
| `items` | opsional | string biasa atau objek `{label, value, icon}`; maksimal 6 |

### File yang Diubah

| File | Perubahan |
| :-- | :-- |
| `backend/services/marketing_campaign.py` | `MOTION_CUE_PROMPT`: tabel pemetaan isi-ke-template, aturan ritme, field `personality`/`entrance`/`exit`/`icon`/`emoji`/`icons`, 6 template baru. |
| `backend/hooks/agent_hook.py` | Whitelist 6 template baru, validasi field baru, `resolve_motion_icon()`, `diversify_motion_cues()`, warning 3 mode beruntun. |
| `backend/tests/test_motion_cues.py` | 17 test baru (whitelist, field baru, diversify, isi prompt). |
| `render-service/src/motion-icons.ts` | **Baru.** 24 ikon SVG stroke + alias emoji (34 entri) + `resolveMotionIcon()` + `motionIconSvg()`. |
| `render-service/src/motion-templates.ts` | `resolveMotionTiming()`, `entranceFromState()`/`entranceToState()`/`exitToState()`, `diversifyMotionCues()`, `motionCueModeWarnings()`, markup + CSS + timeline 6 template baru, variabel `MOTION`/`ENTRANCE`/`EXIT` di halaman cue. |
| `render-service/src/motion-cue-schema.ts` | **Baru.** Skema zod cue dipisah dari `server.ts` supaya bisa diuji tanpa menyalakan server. |
| `render-service/src/server.ts` | Skema cue dipindah ke modul baru; field `personality`/`entrance`/`exit` ditambahkan. |
| `render-service/src/motion-templates.test.ts` | 13 test baru (6 template, ikon/emoji, personality, entrance/exit, diversify, warning mode, skema wire). |

### Catatan Implementasi

1. **Entrance/exit lewat variabel JS.** Halaman cue memuat `var MOTION`, `var ENTRANCE`, `var EXIT`, jadi timing personalitas, state masuk, dan state keluar tetap deterministik terhadap `seek(t)`.
2. **Mask wipe memakai `fromTo`.** `mask_wipe` butuh state akhir `clipPath: inset(0 0% 0 0)` yang eksplisit, jadi pintu masuk memakai `fromTo`, bukan `from` yang membaca nilai terkomputasi.
3. **Rig kamera tidak lagi.exit sendiri.** Rig hanya fokus-in + drift; cue keluar lewat variannya sendiri (`pull_back`/`fade`/`slide_out`) pada `.rig`, jadi tidak ada fade ganda.
4. **Emoji tidak pernah jadi karakter.** Semua emoji di payload dipetakan ke ikon SVG inline, karena Chromium di Colab tidak punya font emoji.
5. **`lower_third` dipaksa `overlay_card`**, sama seperti `speaker_strap`, dan duduk di `top:52%` supaya tidak masuk zona subtitle `72%–88%`.
6. **Skema wire ikut diperbarui.** Zod membuang key yang tidak terdaftar, jadi `personality`/`entrance`/`exit` sempat hilang di pintu render-service sebelum sempat diadamkan. Skema cue dipindah ke `motion-cue-schema.ts` dan sekarang punya test regresi.

### Hasil Validasi Lokal

| Pemeriksaan | Hasil |
| :-- | :-- |
| `python -m pytest tests/test_motion_cues.py tests/test_neon_scribble.py -q` (backend) | 67 passed |
| `npm run build` (render-service) | bersih, tanpa error TypeScript |
| `node --import tsx --test src/*.test.ts` (render-service) | 57 passed |
| Paritas `diversify` Python vs TypeScript (400 kasus acak) | 0 mismatch, idempoten di kedua sisi |
| Paritas peta ikon + alias emoji Python vs TypeScript | id 24/24 sama, alias 34/34 sama |

