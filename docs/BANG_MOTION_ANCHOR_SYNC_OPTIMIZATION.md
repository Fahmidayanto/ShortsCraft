# Optimasi Presisi Sinkronisasi `bang-motion` (`anchor_phrase` Word-Level Auto-Snap)

> **Status:** **SELESAI** — implementasi + unit test hijau (`backend/tests/test_motion_cues.py` 16 test pass)
> **Tujuan:** Membuat setiap `motion_cue` `bang-motion` muncul tepat **±0.15 detik** saat kata kunci diucapkan narasumber (menghilangkan meleset 5–12 detik akibat granularitas segmen transkrip).

### Catatan Implementasi

- `anchor_phrase` disimpan oleh `sanitize_motion_cues()` (di-strip, maks 80 karakter, hanya bila non-kosong) dan diterima render-service sebagai field opsional pada `motionCueSchema`.
- Helper murni `snap_motion_cues_to_transcript()` ada di `backend/hooks/agent_hook.py`; dipanggil dari loop Phase 2/2 `backend/main.py` tepat sebelum `auto_caption_clip(...)`, sehingga otomatis berlaku untuk run normal **dan** re-run Phase 5 tanpa ulang Phase 4.
- Guardrail tetap berlaku setelah snap: helper memanggil `sanitize_motion_cues()` di awal **dan** akhir, sehingga `MOTION_CUE_MIN_START`, `MOTION_CUE_TAIL_GUARD`, dan `MOTION_CUE_MIN_GAP` tetap dijaga.
- Kegagalan snap (transcript rusak / anchor tidak ditemukan) tidak melempar exception: offset hasil kurasi dipertahankan.

---

## 1. Akar Masalah (Temuan Live Job `3302809b`)

1. **`agent_transcript_ready.json` hanya berisi segmen kasar (`10–25 detik/segmen`):**
   - Struktur segmen yang dikirim ke Phase 3 Agent hanya `['start', 'end', 'text']` (`HAS WORDS: False`).
   - Karena tidak ada timestamp per kata di file mirror Agent, nilai `start_offset` yang diestimasi dari awal/tengah segmen bisa meleset **5–12 detik** dari detik kata kunci benar-benar terucap.
2. **Backend sebenarnya sudah memiliki timestamp per kata (`words[]`):**
   - Di `backend/main.py`, objek `transcript` yang masuk ke `auto_caption_clip()` **sudah memuat `words: [{word, start, end}]`** dengan presisi ~`0.05` detik (sumber yang sama dipakai subtitle karaoke Remotion).
3. **Isi cue terlalu lebar (rangkuman 20–30 detik):**
   - Jika 1 cue merangkum isi 30 detik sekaligus, visual terasa tidak cocok dengan kalimat yang sedang terdengar di detik tersebut.

---

## 2. Solusi: `anchor_phrase` Word-Level Auto-Snap

Tambahkan 1 field opsional **`anchor_phrase`** pada setiap item `motion_cues`, lalu backend otomatis menggeser `start_offset` ke timestamp kata persis sebelum dikirim ke `render-service` (`:3100`).

### Contoh Payload `motion_cues` (Phase 3 → Backend)
```json
{
  "id": "cue_2",
  "template": "stat_compare",
  "mode": "cutaway",
  "start_offset": 54.0,
  "duration": 4.2,
  "anchor_phrase": "diskonnya jadi 750",
  "theme": "editorial_dark",
  "data": {
    "kicker": "NEGOTIATION POWER",
    "left_label": "HARGA MARKET",
    "left_value": "1000",
    "left_tone": "neutral",
    "right_label": "HARGA NEGO",
    "right_value": "600",
    "right_tone": "positive",
    "stamp": "DISKON 40%",
    "footnote": "Beli besar = langsung untung hari pertama"
  }
}
```

### Aturan Konten Kurasi (Micro-Window Discipline)
- Setiap cue **wajib** mewakili kalimat yang sedang diucapkan dalam jendela **3–4 detik** tepat setelah `anchor_phrase` (bukan rangkuman 30 detik).
- `anchor_phrase` berisi **2–5 kata unik** yang persis muncul di transkrip klip tersebut (contoh: `"beli Twitter"`, `"diskonnya jadi 750"`, `"untungnya $1"`).
- Tetap patuhi *Anti-Slide Rules* `bang-motion` (maks 2 cue per klip, maks 2 tingkat teks).

---

## 3. Spesifikasi Detail Perbaikan Kode

### File 1: `backend/hooks/agent_hook.py`

1. **Pertahankan `anchor_phrase` di `sanitize_motion_cues()`:**
   - Tambahkan field opsional `"anchor_phrase"` (string di-strip, maks `80` karakter, hanya disertakan jika non-kosong) ke dalam dict output `accepted.append(...)`.
2. **Tambah helper murni `snap_motion_cues_to_transcript(cues, transcript, clip_start, clip_end)`:**
   - **Signature:**
     ```python
     def snap_motion_cues_to_transcript(
         cues: Any,
         transcript: Optional[Dict[str, Any]],
         clip_start: float,
         clip_end: float,
         lead_in: float = 0.15,
     ) -> List[Dict[str, Any]]:
     ```
   - **Langkah algoritma:**
     1. Jika `cues` kosong atau bukan list → kembalikan `[]`.
     2. Sanitasi awal: `clip_duration = max(0.0, float(clip_end) - float(clip_start))`; panggil `cleaned = sanitize_motion_cues(cues, clip_duration=clip_duration)`.
     3. Kumpulkan seluruh token kata `(norm_word, word_start)` dari `transcript.get("segments", [])` yang berada pada `[clip_start - 0.5, clip_end + 0.5]`:
        - Jika segmen punya `words` (list of `{word/text, start, end}`): pakai `words` langsung.
        - Jika segmen tidak punya `words`: fallback interpolasi linear per kata di dalam `[seg.start, seg.end]` agar tetap jauh lebih presisi daripada awal segmen!
     4. Normalisasi token: `re.sub(r"[^a-z0-9$%]+", "", token.lower())` (abaikan token kosong).
     5. Untuk tiap cue yang memiliki `anchor_phrase`:
        - Tokenisasi `anchor_phrase` dengan normalisasi yang sama (`needle`).
        - **Prioritas 1 (Exact contiguous match):** cari semua indeks `j` di mana `haystack[j : j + len(needle)] == needle`. Jika ada lebih dari satu, pilih yang `word_start - clip_start` paling dekat dengan `cue["start_offset"]` awal.
        - **Prioritas 2 (Fuzzy window match):** jika exact match tidak ada dan `len(needle) >= 2`, scan jendela `len(needle) + 2` kata; hitung rasio kecocokan token (`matched / len(needle)`). Ambil match dengan skor ≥ `0.6` (tie-breaker: terdekat dengan `start_offset` awal).
        - Jika ketemu `matched_word_start`:
          - `new_offset = round(max(MOTION_CUE_MIN_START, matched_word_start - clip_start - lead_in), 3)`
          - Log 1 baris: `print(f"🎯 [motion-sync] {cue['id']} snapped {old_offset}s -> {new_offset}s (anchor={anchor!r})", flush=True)`
          - Update `cue["start_offset"] = new_offset`.
     6. **Validasi ulang guardrails akhir:** panggil `sanitize_motion_cues(updated, clip_duration=clip_duration)` agar hasil snap tetap dijamin menghormati `MOTION_CUE_MIN_START (3.5s)`, `MOTION_CUE_TAIL_GUARD (1.5s)`, dan `MOTION_CUE_MIN_GAP (3.0s)` (anti-overlap).
   - **Fail-safe:** jika `transcript` None/rusak atau `anchor_phrase` tidak ketemu, pertahankan `start_offset` awal tanpa melempar exception.

### File 2: `backend/main.py`

Di loop Phase 2/2 (sekitar baris `2720`, tepat sebelum pemanggilan `auto_caption_clip(...)`):
- Panggil `snap_motion_cues_to_transcript`:
  ```python
  raw_cues = clip.get("motion_cues")
  synced_cues = (
      agent_hook.snap_motion_cues_to_transcript(raw_cues, transcript, start, end)
      if raw_cues else None
  )
  ```
- Teruskan `motion_cues=synced_cues` ke `auto_caption_clip(...)`.
- **Keuntungan:** otomatis berlaku baik untuk run normal maupun **Re-run Phase 5 (Remotion)** dari hover bubble UI tanpa perlu ulang Phase 4!

### File 3: `render-service/` (Tidak Perlu Perubahan Berat)
- `render-service/src/server.ts` (`motionCueSchema`): opsional tambah `anchor_phrase: z.string().optional()` agar tidak ditolak jika ikut terkirim (atau biarkan Zod strip field ekstra secara default — `z.object()` default sudah strip unknown keys, jadi aman tanpa edit wajib).

---

## 4. Pengujian Ringan (Laptop Lokal — `< 2 detik`, Tanpa Chromium/FFmpeg)

Tambahkan 5 unit test murni di **`backend/tests/test_motion_cues.py`** (pure Python, memakai mock `transcript` dengan `words[]`):

1. `test_snap_exact_anchor_phrase_updates_start_offset`:
   - `anchor_phrase="diskonnya jadi 750"` di detik `2865.2` (clip start `2804.9`) → `start_offset` bergeser otomatis dari `54.0` ke `60.15` (`2865.2 - 2804.9 - 0.15`).
2. `test_snap_ignores_case_and_punctuation`:
   - `anchor_phrase="Beli Twitter!"` cocok dengan kata `"beli"`, `"twitter."` di transkrip.
3. `test_snap_fuzzy_match_and_nearest_disambiguation`:
   - Jika frasa muncul 2 kali dalam klip, memilih kemunculan yang paling dekat dengan `start_offset` awal; dan toleran 1 kata meleset (skor ≥ `0.6`).
4. `test_snap_falls_back_cleanly_when_unmatched_or_missing_words`:
   - Tanpa `anchor_phrase`, tanpa `words[]`, atau `anchor_phrase` tidak ditemukan → tidak error, tetap mempertahankan `start_offset` awal (atau interpolasi segmen bila cocok).
5. `test_snap_preserves_guardrails_and_anti_overlap`:
   - Dua cue yang setelah di-snap jaraknya < `3.0s` tetap disaring aman oleh `sanitize_motion_cues()`, dan cue di detik `< 3.5s` di-clamp ke `3.5s`.

### Command Validasi Ringan
```powershell
python -m pytest backend/tests/test_motion_cues.py -v
```
- **Target:** seluruh test pass dalam **`< 2 detik`**, 0 proses Chromium, 0 proses FFmpeg.
