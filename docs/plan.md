# Plan Perbaikan Kualitas Pemilihan Clip Berbasis Transcript

## Status

- Dokumen: draft untuk review
- Scope: backend clip-selection pipeline dan pengujiannya
- Implementasi kode: belum dimulai
- Perubahan frontend: tidak direncanakan pada tahap awal

## 1. Tujuan

Memperbaiki pipeline Clip Generator agar setiap clip:

1. Memiliki pembuka yang dapat dipahami tanpa konteks sebelumnya.
2. Menyampaikan satu gagasan yang informatif dan utuh.
3. Memiliki alur `hook -> context -> payoff/conclusion`.
4. Tidak dimulai atau diakhiri di tengah kalimat, klausa, pertanyaan, jawaban, atau gagasan.
5. Tetap berada dalam batas durasi yang dipilih pengguna.
6. Ditolak apabila tidak dapat dibuat utuh tanpa memotong payoff.

Prinsip produk utama: **lebih baik menghasilkan lebih sedikit clip berkualitas daripada memenuhi target jumlah dengan clip yang terpotong.**

## 2. Bukti Masalah dari Hasil Terbaru

Metadata terbaru yang diperiksa:

`backend/output/5842811c-3a41-48a0-bc48-effd75355136/5842811c-3a41-48a0-bc48-effd75355136_Buat Lu Yang Ngerasa Ketinggalan Jauh Dalam Hidup_metadata.json`

Ringkasan temuan:

| Clip | Durasi | Masalah start | Masalah end |
|---|---:|---|---|
| 1 | 28.14 s | Valid | Berakhir pada `tapi lu masih belum`; kata `tau` berada setelah clip |
| 2 | 19.07 s | Valid | Berakhir pada `lu tuh`; payoff `masih belum ketinggalan` terpotong |
| 3 | 28.11 s | Dimulai pada `bodoh?`, terpisah dari pertanyaan sebelumnya | Berakhir pada `gua`; kelanjutan `bilang ya` terpotong |
| 4 | 29.30 s | Dimulai pada `tunda terus ya`, kehilangan subjek sebelumnya | Relatif lengkap |
| 5 | 26.88 s | Dimulai pada `lalu gua`, kehilangan konteks `5 tahun` | Berakhir pada `bertanggung jawab terhadap`; objeknya terpotong |

Kesimpulan awal:

- 5 dari 5 clip memiliki setidaknya satu boundary yang tidak layak.
- 4 dari 5 clip memiliki ending yang belum selesai.
- Masalah bukan disebabkan batas maksimum 60 detik karena semua clip masih di bawah 30 detik.
- LLM memilih timestamp terlalu cepat, lalu post-processing hanya merapikannya ke batas kata terdekat.

## 3. Analisis Akar Masalah

### 3.1 Kontrak output LLM belum dapat diverifikasi

Detail pass saat ini terutama mengembalikan `start`, `end`, skor, dan copy pemasaran. Model tidak wajib menunjukkan:

- kalimat pembuka yang dipilih;
- kalimat penutup yang dipilih;
- inti gagasan;
- payoff;
- alasan mengapa gagasan sudah selesai.

Akibatnya, backend tidak mempunyai bukti yang bisa dibandingkan dengan transcript untuk memastikan timestamp benar.

### 3.2 Snapping bersifat akustik, bukan semantik

`snap_clip_to_words()` di `backend/clip_selection.py` memastikan batas berada di sekitar awal/akhir kata. Fungsi tersebut belum memahami bahwa:

- akhir sebuah kata belum tentu akhir kalimat;
- tanda koma belum tentu akhir gagasan;
- jeda singkat dapat terjadi di tengah kalimat;
- sebuah kalimat dapat selesai secara gramatikal tetapi masih membutuhkan payoff sesudahnya.

Contoh: akhir setelah kata `terhadap` valid sebagai word boundary, tetapi tidak valid sebagai semantic boundary.

### 3.3 Tidak ada validation gate setelah LLM

Setelah timestamp di-snap, hasil langsung diteruskan ke metadata dan rendering. Belum ada tahap yang menilai:

- apakah pembuka merupakan kelanjutan;
- apakah ending menggantung;
- apakah pertanyaan memperoleh jawaban;
- apakah klaim memperoleh penjelasan atau payoff;
- apakah clip dapat berdiri sendiri.

### 3.4 Instruksi kualitas bersaing dengan target jumlah

Prompt meminta model bekerja melalui setiap shortlisted window dan menganggap window tanpa clip sebagai pengecualian. Tekanan ini dapat membuat model tetap mengeluarkan kandidat yang boundary-nya lemah.

### 3.5 Candidate window dan clip boundary adalah dua masalah berbeda

`build_transcript_windows()` sudah berusaha menutup window pada Whisper segment boundary. Namun detail pass masih bebas memilih timestamp di dalam window. Window utuh tidak menjamin clip di dalamnya utuh.

## 4. Arsitektur Target

```mermaid
flowchart LR
    A[Whisper transcript + word timestamps] --> B[Build semantic units]
    B --> C[Scoring windows]
    C --> D[LLM selects complete story candidates]
    D --> E[Resolve timestamp anchors to semantic boundaries]
    E --> F{Deterministic validation}
    F -->|valid| G[Quality ranking and deduplication]
    F -->|repairable| H[Expand or shift boundaries]
    H --> F
    F -->|invalid| I[Reject candidate]
    G --> J[Metadata and rendering]
```

LLM bertugas memilih **gagasan dan struktur cerita**. Backend bertugas menetapkan serta memvalidasi **timestamp final**.

## 5. Desain Data

### 5.1 Semantic unit

Tambahkan representasi internal yang dibangun dari transcript:

```json
{
  "id": "unit_0042",
  "start": 45.12,
  "end": 49.84,
  "text": "Lu tuh masih belum ketinggalan.",
  "boundary_type": "sentence",
  "pause_before": 0.18,
  "pause_after": 0.42
}
```

Sumber boundary, dengan urutan prioritas:

1. Terminal punctuation: `.`, `?`, `!` dan padanannya.
2. Whisper segment boundary yang didukung jeda audio.
3. Silence gap yang cukup panjang.
4. Clause boundary sebagai fallback untuk transcript tanpa punctuation yang baik.

Konstanta seperti ambang jeda harus dapat diuji dan dikonfigurasi, bukan tersebar sebagai magic number.

### 5.2 Kontrak detail-pass LLM

Pertahankan field metadata yang sudah ada dan tambahkan field internal/backward-compatible:

```json
{
  "start": 28.39,
  "end": 48.20,
  "source_window_id": "window_001",
  "opening_quote": "Hidup lu mau dibawa ke mana?",
  "closing_quote": "Lu tuh masih belum ketinggalan.",
  "core_message": "Perasaan tertinggal tidak berarti hidup sudah gagal.",
  "payoff": "Lu masih belum ketinggalan.",
  "complete_thought": true,
  "predicted_score": 76
}
```

Ketentuan:

- `opening_quote` dan `closing_quote` harus berupa kutipan verbatim dari candidate window.
- Timestamp dari LLM dianggap sebagai anchor, bukan keputusan final.
- Field baru tidak harus disimpan ke metadata publik jika hanya diperlukan untuk validasi internal.
- Response schema harus menolak tipe data yang tidak sesuai, tetapi kegagalan satu kandidat tidak boleh menggagalkan seluruh job.

## 6. Strategi Boundary Resolution

### 6.1 Resolve start

Untuk anchor start dari LLM:

1. Temukan semantic unit yang mengandung atau paling dekat dengan anchor.
2. Periksa apakah unit dimulai dengan continuation marker, jawaban tanpa pertanyaan, atau referensi yang tidak jelas.
3. Jika perlu, perluas ke unit sebelumnya sampai konteks minimum terpenuhi.
4. Tambahkan lead-in silence kecil tanpa mengambil kata dari gagasan sebelumnya.
5. Jika perluasan menyebabkan durasi melebihi maksimum, coba geser start ke unit berikutnya yang masih mandiri.
6. Jika tidak ada start mandiri, tolak kandidat.

Sinyal start yang perlu ditinjau, bukan langsung ditolak secara buta:

- konjungsi lanjutan seperti `dan`, `tapi`, `jadi`, `lalu`, `karena`;
- kata ganti/referensi seperti `itu`, `ini`, `dia`, `mereka` tanpa antecedent;
- jawaban seperti `iya`, `nggak`, `betul` tanpa pertanyaan;
- potongan yang diawali predikat atau objek karena subjek berada di luar clip.

### 6.2 Resolve end

Untuk anchor end dari LLM:

1. Temukan semantic unit yang mengandung anchor.
2. Selalu sertakan seluruh unit tersebut.
3. Lanjutkan sampai terdapat terminal boundary yang layak dan payoff sudah tercakup.
4. Tambahkan tail silence kecil setelah kata terakhir.
5. Jangan berhenti pada konstruksi menggantung.
6. Jika ending lengkap melewati durasi maksimum, coba pindahkan start lebih dekat tanpa membuang konteks wajib.
7. Jika tetap tidak muat, tolak kandidat.

Contoh ending berisiko:

- conjunction/preposition: `tapi`, `karena`, `dengan`, `terhadap`, `untuk`;
- determiner/relative marker: `yang`;
- auxiliary/modal: `akan`, `harus`, `bisa` ketika predikat belum muncul;
- subject-only ending: `gua`, `lu`, `dia`;
- pertanyaan retoris yang jawabannya merupakan payoff utama sesudah boundary.

Daftar kata hanyalah sinyal. Keputusan final harus mempertimbangkan punctuation, unit berikutnya, jeda, dan struktur transcript agar tidak menghasilkan false positive.

### 6.3 Urutan repair

Urutan yang konsisten:

1. Extend end ke penyelesaian gagasan.
2. Extend start ke konteks minimum.
3. Jika terlalu panjang, shift start ke semantic unit mandiri berikutnya.
4. Jika masih terlalu panjang, cari end/payoff alternatif yang benar-benar selesai.
5. Reject jika tidak ada kombinasi valid.

Backend tidak boleh memotong ending ke kata terakhir sebelum `max_duration`, karena strategi tersebut dapat menciptakan potongan gramatikal yang rusak.

## 7. Semantic Validation Gate

Setiap kandidat harus menghasilkan hasil validasi internal:

| Check | Tujuan |
|---|---|
| `duration_valid` | Berada dalam rentang durasi pengguna |
| `start_on_boundary` | Dimulai pada semantic unit yang valid |
| `end_on_boundary` | Berakhir setelah semantic unit selesai |
| `opening_grounded` | Opening quote ditemukan dalam transcript |
| `closing_grounded` | Closing quote ditemukan dalam transcript |
| `context_independent` | Tidak membutuhkan konteks eksternal yang wajib |
| `hook_present` | Ada alasan kuat untuk menonton sejak awal |
| `payoff_present` | Janji/pertanyaan/claim di dalam clip diselesaikan |
| `no_dangling_syntax` | Tidak berhenti pada konstruksi menggantung |
| `no_overlap_duplicate` | Tidak menduplikasi clip lain secara berlebihan |

Status kandidat:

- `valid`: diteruskan ke ranking.
- `repairable`: boundary diperluas/digeser lalu divalidasi ulang.
- `invalid`: dibuang dengan reason code.

Reason code disimpan di log diagnostik, misalnya `DANGLING_END`, `MISSING_CONTEXT`, `MISSING_PAYOFF`, `DURATION_OVERFLOW`, dan `QUOTE_NOT_GROUNDED`.

## 8. Perubahan Prompt LLM

Revisi `DETAIL_PROMPT_TEMPLATE` di `backend/gemini_worker.py` dengan aturan berikut:

1. Definisikan clip layak sebagai satu complete thought.
2. Minta model mengidentifikasi hook, konteks, dan payoff sebelum memilih timestamp.
3. Minta kutipan pembuka dan penutup secara verbatim.
4. Nyatakan timestamp hanyalah anchor yang harus sesuai kutipan.
5. Berikan contoh positif dan negatif pemotongan boundary.
6. Izinkan model mengembalikan lebih sedikit clip jika kandidat tidak lengkap.
7. Ubah tekanan `HOW MANY` sehingga minimum menjadi target, bukan alasan untuk padding.
8. Tegaskan urutan prioritas:
   - completeness;
   - factual grounding;
   - standalone value;
   - hook strength;
   - jumlah clip.

Contoh aturan inti untuk prompt:

> A valid clip contains one complete thought: hook, enough context to understand it, and a payoff or conclusion. The final spoken words must sound complete when playback stops. If the full thought cannot fit within the duration limit, skip the candidate. Never shorten the ending to satisfy duration or clip-count targets.

## 9. Rencana Implementasi Bertahap

### Phase 1 — Regression fixture dan baseline

Target file:

- `backend/tests/fixtures/clip_boundary_latest.json` (baru)
- `backend/tests/test_clip_selection.py` (baru atau perluasan test yang relevan)

Pekerjaan:

1. Ambil subset minimum transcript dari hasil terbaru untuk setiap boundary bermasalah.
2. Hilangkan kebutuhan membaca file video besar dalam unit test.
3. Dokumentasikan expected corrected start/end atau expected rejection.
4. Buat failing tests sebelum mengubah resolver.

Exit criteria:

- Seluruh kasus nyata dapat direproduksi cepat dan deterministik.
- Test gagal karena boundary masih mengikuti kata terdekat.

### Phase 2 — Semantic unit builder

Target file:

- `backend/clip_selection.py`
- `backend/tests/test_clip_selection.py`

Pekerjaan:

1. Tambahkan pure function untuk membangun semantic units.
2. Gabungkan punctuation, segment boundary, dan silence gap.
3. Pertahankan word-level start/end sebagai ground truth timestamp.
4. Tangani transcript tanpa word timestamps dengan fallback yang aman.

Exit criteria:

- Unit dapat dibentuk untuk Bahasa Indonesia dan English.
- Kalimat yang terbagi ke beberapa Whisper segment dapat digabung dengan benar.
- Segment panjang yang berisi beberapa kalimat dapat dipecah.

### Phase 3 — Semantic boundary resolver

Target file:

- `backend/clip_selection.py`
- `backend/tests/test_clip_selection.py`

Pekerjaan:

1. Tambahkan resolver baru; jangan langsung menghapus `snap_clip_to_words()` karena dipakai juga oleh `backend/recut.py`.
2. Gunakan resolver baru hanya pada clip-selection pipeline terlebih dahulu.
3. Implementasikan extend, shift, duration repair, dan reject.
4. Pertahankan lead/tail silence yang natural.

Exit criteria:

- Empat ending terpotong pada fixture terbaru diperpanjang secara benar.
- Start clip 3, 4, dan 5 diperbaiki atau kandidat ditolak.
- Tidak ada hasil yang melanggar durasi.

### Phase 4 — Prompt dan response schema

Target file:

- `backend/gemini_worker.py`
- test schema/prompt terkait

Pekerjaan:

1. Tambahkan field kutipan dan struktur gagasan ke `DetailClipModel`.
2. Revisi detail prompt.
3. Tambahkan validasi grounding terhadap candidate window.
4. Sediakan fallback kompatibel untuk provider yang tidak mengembalikan field tambahan.

Exit criteria:

- Structured output tervalidasi.
- Quote yang tidak ditemukan ditandai, diperbaiki, atau kandidat dibuang.
- Hook/title/description yang sudah ada tetap berfungsi.

### Phase 5 — Integration ke pipeline

Target file:

- `backend/main.py`
- `backend/clip_selection.py`
- integration tests terkait

Pekerjaan:

1. Ganti snapping final khusus clip selection dengan semantic resolution.
2. Jalankan validation gate sebelum trimming/ranking final.
3. Pastikan ranking hanya membandingkan kandidat valid.
4. Simpan diagnostics ringkas agar hasil job dapat diaudit.
5. Pastikan kegagalan satu kandidat tidak menggagalkan job.

Catatan urutan pipeline yang direkomendasikan:

`LLM candidates -> semantic resolve -> validate/repair/reject -> deduplicate -> rank -> limit count -> render`

Exit criteria:

- Metadata hanya memuat kandidat yang lolos validation gate.
- Renderer menerima timestamp final yang sudah diselesaikan.

### Phase 6 — Evaluasi kualitas dan tuning

Pekerjaan:

1. Jalankan pipeline pada sedikitnya tiga tipe video:
   - monolog Bahasa Indonesia;
   - podcast/interview dengan pergantian pembicara;
   - transcript English.
2. Bandingkan hasil lama dan baru tanpa mengubah source video.
3. Ukur:
   - dangling-start rate;
   - dangling-end rate;
   - rejection rate;
   - rata-rata perubahan start/end;
   - jumlah clip valid per job;
   - distribusi durasi.
4. Lakukan visual/audio spot check pada awal dan akhir setiap clip.

Exit criteria:

- Tidak ada regression fixture yang kembali terpotong.
- Tidak terjadi penurunan besar jumlah clip tanpa reason code yang jelas.
- Tidak ada duplikasi berlebihan akibat boundary expansion.

## 10. Strategi Pengujian

### Unit tests

- Membentuk semantic units dari punctuation.
- Membentuk boundary dari silence saat punctuation hilang.
- Menggabungkan segment yang terpotong di tengah kalimat.
- Memecah segment yang berisi beberapa kalimat.
- Memperluas ending menggantung.
- Memperbaiki start yang kehilangan konteks.
- Menolak kandidat ketika complete thought melewati maksimum durasi.
- Mempertahankan clip yang sudah valid tanpa perubahan besar.
- Menangani transcript kosong atau timestamp tidak valid.
- Menjaga start/end di dalam durasi video.

### Regression tests

- `tapi lu masih belum` harus menyertakan `tau`.
- `lu tuh` harus menyertakan `masih belum ketinggalan`.
- `Itu jalan bodoh, gua` harus menyertakan penyelesaiannya.
- `bertanggung jawab terhadap` harus menyertakan objeknya.
- Start `lalu gua` harus memperoleh konteks `5 tahun` atau ditolak.

### Integration tests

- Structured LLM response diparse dan divalidasi.
- Candidate invalid tidak dirender.
- Candidate repairable menggunakan timestamp hasil repair.
- Metadata lama tetap dapat dibaca frontend.
- Auto Hook Headline tetap memiliki batas 10 kata, 60 karakter, dan maksimal 1 emoji.

### Manual QA

- Dengarkan 2–3 detik pertama dan terakhir setiap hasil clip.
- Pastikan ending terasa final tanpa melihat transcript.
- Pastikan headline tidak menjanjikan hal yang tidak dibayar oleh isi clip.
- Pastikan subtitle terakhir sesuai audio terakhir dan tidak terpotong.

## 11. Acceptance Criteria

Perbaikan dianggap selesai ketika:

1. Semua regression case dari hasil terbaru diperbaiki atau ditolak secara eksplisit.
2. Tidak ada rendered clip yang berakhir pada kalimat/klausa menggantung dalam evaluation set.
3. Tidak ada rendered clip yang dimulai dari fragmen tanpa konteks wajib.
4. Setiap clip yang lolos memiliki hook, konteks minimum, dan payoff/conclusion.
5. Semua quote dari LLM grounded pada transcript.
6. Semua timestamp final berada pada word dan semantic boundary yang valid.
7. Semua clip mematuhi pilihan minimum/maksimum durasi.
8. Jika complete thought tidak muat, kandidat ditolak dan bukan dipotong paksa.
9. Existing backend tests tetap lulus.
10. Caption spacing, caption timing, Auto Hook Headline, recut, dan rendering tidak mengalami regression.
11. Laporan before/after untuk output terbaru menunjukkan transcript di sekitar boundary final.

## 12. Observability

Tambahkan log terstruktur per kandidat tanpa menyimpan data sensitif tambahan:

- original anchor start/end;
- resolved start/end;
- start/end delta;
- validation status;
- repair actions;
- rejection reason;
- source window ID;
- duration sebelum dan sesudah repair.

Log tidak perlu mencetak seluruh transcript. Kutipan pendek di sekitar boundary sudah cukup untuk diagnosis.

## 13. Risiko dan Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Punctuation transcript tidak akurat | Resolver salah mengenali kalimat | Kombinasikan punctuation, segment, dan silence |
| Boundary expansion melewati maksimum durasi | Clip invalid atau terlalu panjang | Shift start, cari unit alternatif, lalu reject |
| Daftar dangling words menghasilkan false positive | Kalimat valid ikut diperpanjang | Perlakukan kata sebagai sinyal, bukan aturan tunggal |
| Jumlah clip turun | User merasa hasil terlalu sedikit | Tampilkan hanya clip valid; ukur rejection reason sebelum tuning target |
| Prompt lebih panjang meningkatkan token cost | Biaya inference naik | Kirim semantic units ringkas dan gunakan field minimum |
| Provider LLM berbeda kualitas/schema | Pipeline tidak konsisten | Deterministic validator tetap menjadi source of truth |
| Perubahan `snap_clip_to_words()` merusak recut | Regression fitur lain | Buat resolver terpisah dan migrasikan call site secara bertahap |
| Clip yang diperpanjang saling overlap | Duplikasi konten | Deduplicate setelah semantic resolution |

## 14. Scope Boundaries

Yang termasuk:

- transcript semantic units;
- prompt dan schema detail clip selection;
- semantic boundary resolution;
- validation/repair/reject gate;
- ranking setelah validasi;
- tests, diagnostics, dan quality evaluation.

Yang tidak termasuk dalam implementasi ini:

- perubahan desain UI Clip Generator;
- perubahan caption styling atau spacing;
- perubahan Auto Hook Headline;
- perubahan reframing/layout;
- penambahan provider LLM baru;
- penggunaan LLM kedua sebagai validator secara default;
- perubahan database atau sistem billing.

## 15. Keputusan yang Perlu Disetujui

Sebelum implementasi, konfirmasi prinsip berikut:

1. Kandidat yang tidak dapat memuat complete thought dalam durasi maksimum akan ditolak.
2. Minimum clip diperlakukan sebagai target, bukan kewajiban mutlak.
3. Deterministic semantic validator menjadi source of truth untuk timestamp final.
4. Panggilan LLM kedua tidak ditambahkan pada versi pertama; digunakan hanya jika evaluasi menunjukkan validator lokal belum cukup.
5. Implementasi dilakukan bertahap dengan fixture hasil terbaru sebagai regression gate pertama.

## 16. Definition of Done

- Implementasi seluruh phase inti selesai.
- Unit, regression, dan integration tests lulus.
- Output terbaru berhasil diregenerasi atau disimulasikan dengan boundary yang utuh.
- Before/after report tersedia.
- Tidak ada perubahan di luar scope.
- Dokumentasi keputusan dan tuning threshold diperbarui.

