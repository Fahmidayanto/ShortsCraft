# Dynamic subtitles

Klip baru dengan preset **Dynamic Captions** (ID `kinetic`, alias `dynamic`)
memakai variasi per frasa. Untuk klip lama, buka **Subtitle → Dynamic** lalu
terapkan ke satu klip atau semua klip. Video lama baru berubah saat diterapkan.

Lima perlakuan visual: teks bertingkat, lingkaran hand-drawn scribble, kata
kunci miring, garis bawah, dan badge berwarna. Setiap kata masuk dengan
flicker singkat; kata penting mendapat pop dan glow yang lebih kuat. Ukuran
kata pendukung lebih kecil; aksen bergantian kuning, pink, dan cyan. Angka
diprioritaskan untuk badge. Pemilihan kata menggunakan aturan
Indonesia/Inggris lokal, tanpa panggilan AI tambahan.

Posisi biasa mengikuti pilihan top/middle/bottom. Rentang split-screen memakai
seam tengah dan teks ringkas. Preset Classic, Pop, Glow, dan karaoke lama tetap
tersedia.

Layout **Side Caption Punch-in** menggabungkan face tracking, punch-in hingga
1.28x, dan Dynamic Captions. Selama punch, subjek bergerak ke sekitar 32% lebar
frame dan caption memakai zona kanan (`x` 50-96%, `y` 27-47%). Rentang gerak
disimpan bersama metadata layout, sehingga preview, auto-caption, dan restyle
ASS memakai penempatan yang sama. Scene split/screencast/general tetap memakai
layout amannya dan tidak dipaksa ke side caption.

`backend/dynamic_captions.py` menghasilkan satu rencana dengan koordinat,
ukuran, warna, dan waktu tiap kata. `/api/subtitle/preview` mengembalikannya
setelah memeriksa pemilik job. Preview Remotion menggambar rencana tersebut;
ekspor ASS memakai rencana yang sama. Bentuk glyph dapat sedikit berbeda
menurut font yang tersedia pada sistem. Render mengikuti ukuran video asli.
Perubahan teks ikut dikirim saat menerapkan satu klip; penerapan massal
memakai transkrip masing-masing klip. Preview gagal ditampilkan sebagai error,
tanpa berpura-pura memakai variasi yang belum berhasil dimuat.

Validasi:

```powershell
python -m unittest discover -s backend/tests -p test_dynamic_captions.py -v
python backend/tests/render_dynamic_demo.py <path-video-klip-1>
cd frontend
npm run build
# PLAYWRIGHT_MODULE: lokasi instalasi Playwright yang tersedia.
# SUBTITLE_TEST_VIDEO: lokasi MP4 sampel lokal untuk fixture browser.
node tests/dynamic-subtitles.e2e.mjs
```

Artefak contoh dan screenshot masuk `frontend/test-results/dynamic-subtitles/`
yang diabaikan Git. Demo mengambil transkrip dari metadata klip, tanpa mengubah
job asal. Backend perlu menjalankan kode terbaru agar endpoint preview tersedia.
