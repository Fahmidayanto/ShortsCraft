# Plan Optimasi 3: Auto-Generate `motion_cues` di Mode 1 (Groq Auto-Curation)

> **Status:** ✅ **Selesai** (implementasi + verifikasi ringan lokal)  
> **Target:** Membuat jalur otomatis non-watcher (`auto_curate_hypit_clip` / Groq Mode 1) ikut menghasilkan `motion_cues` + `anchor_phrase`, bukan hanya Mode 2 Antigravity Watcher.

---

## 1. Masalah Saat Ini

Saat ini `motion_cues` dan `anchor_phrase` hanya dihasilkan saat user memakai **Mode 2 (`watch_hook.py --agent`)**. Jika job berjalan dengan **Mode 1 / Groq fallback** (`auto_curate_hypit_clip()` di `backend/hooks/watch_hook.py`), output klip tidak memiliki `motion_cues`, sehingga fitur `bang-motion` tidak aktif.

---

## 2. Desain Perubahan

### A. Perluasan Prompt & Output Schema Groq di `watch_hook.py`
1. Di `auto_curate_hypit_clip()` (`backend/hooks/watch_hook.py`), perbarui system/user prompt ke Groq agar setiap objek klip boleh menyertakan opsional `motion_cues`:
   - `template`: pilih dari `stat_compare`, `checklist_steps`, `kinetic_punch`, `quote_callout`
   - `mode`: `cutaway` atau `overlay_card`
   - `anchor_phrase`: **wajib** kutipan kata persis dari segmen transkrip klip (3–7 kata) agar `snap_motion_cues_to_transcript()` di `backend/main.py` bisa mengunci timestamp ke level kata.
   - `start_offset`, `duration`, `data`: sesuai kontrak template.
2. Tambahkan env flag `ENABLE_GROQ_MOTION_CUES` (default `1` / aktif) agar bisa dimatikan cepat jika diperlukan.

### B. Post-Processing Aman di Python
- Setelah JSON dari Groq diterima, lewatkan `clip["motion_cues"]` ke `agent_hook.sanitize_motion_cues(cues, clip_duration)` sebelum disimpan ke `agent_clips_override.json` / metadata.
- Jika Groq tidak mengembalikan `motion_cues` atau format JSON cue cacat, drop cue-nya saja tanpa menggagalkan kurasi klip utama.

---

## 3. File yang Diubah

| File | Perubahan |
| :--- | :--- |
| `backend/services/marketing_campaign.py` | Prompt Groq + parser `motion_cues` (prompt Groq sebenarnya ada di sini, bukan di `watch_hook.py`). |
| `backend/hooks/watch_hook.py` | Timeline klip-relative untuk model + gate env `ENABLE_GROQ_MOTION_CUES` + attach cue ke klip. |
| `backend/tests/test_motion_cues.py` | Unit test dengan Groq JSON dimock (tanpa API sungguhan): cue valid tersimpan, cue rusak terbuang aman, prompt memuat kontrak cue. |

---

## 4. Validasi Ringan Lokal (Tanpa API Call / Render)

```powershell
# Jalankan unit test dengan mock response Groq (< 1 detik)
pytest backend/tests/test_motion_cues.py -v
```

> **Catatan:** Jangan jalankan pipeline video penuh di lokal. Uji end-to-end dengan API Groq dilakukan di Colab setelah push.

---

## 5. Catatan Implementasi

### A. Prompt & Parser Groq (`backend/services/marketing_campaign.py`)

Prompt Groq **tidak** tinggal di `watch_hook.py` — pemanggilan Groq sebenarnya ada di `generate_platform_captions_llm()`. Karena itu kontrak cue dilatation di sana:

- Signature gaining: `motion_cues: bool = False`, `cue_timeline: str = ""` (default menjaga backward-compatible untuk pemanggil lama).
- Saat `motion_cues=True`:
  - Prompt sistem menambah aturan ke-6 (template, mode, `start_offset`, `duration`, `anchor_phrase`, `data`).
  - Daftar key JSON diperluas → `..., motion_cues`.
  - Prompt user menyertakan **timeline klip-relative** (`[0.0-8.0] teks ...`).
  - Budget token naik (`2048 → 3072` model utama, `900 → 1400` fallback) karena JSON bertambah.
- **Jumlah cue di prompt = dinamis** (`cue_clip_duration`): `max(2, floor(durasi_klip / 15))` → 30s = "1-2 cues", 90s = "1-6 cues". Satu cue per ~15 detik: klip panjang boleh lebih ekspresif, klip pendek tetap irit. Ini **saran**, bukan gate — `agent_hook.sanitize_motion_cues()` (+ `BANG_MOTION_MAX_CUES`) tetap satu-satunya otoritas jumlah cue.
- Parser: `parsed["motion_cues"]` yang berupa **list** langsung dikembalikan apa adanya di `fallback["motion_cues"]` — sanitasi tetap milik `agent_hook` (satu gerbang tunggal).

### B. Mode 1 di `backend/hooks/watch_hook.py`

- `motion_cues_enabled()` — env `ENABLE_GROQ_MOTION_CUES` (default **aktif**; `0`/`false`/`off`/`no` mematikan). Mematikan = model tidak diminta cue, bukan job gagal.
- `build_cue_timeline(segments, clip_start, clip_end, limit=80)` — baris transkrip bertimestamp **relatif terhadap awal klip**. Tanpa ini model tidak tahu detik ke berapa cue harus placed (transkrip lama tanpa jam).
  - Batas 80 baris, bukan 40: klip 90s dengan segmen pendek bisa lebih dari 40 baris.
  - Saat baris melebihi batas, **kepala dan ekor** dipertahankan (bukan 80 baris pertama): pembuka membawa hook, ekor membawa punchline — ekor klip tidak boleh hilang diam-diam.
- `extract_window()` meminta cue pada **panggilan Groq yang sama** (tidak ada API call tambahan → biaya & latency tidak naik), lalu menempelkannya ke `clip["motion_cues"]` apa adanya.

### C. Sanitasi

Cue dari Mode 1 **tidak** disanitasi dua kali: `extract_window()` menempelkan cue mentah, lalu `agent_hook.submit_agent_clips()` (satu-satunya gerbang cue, sama dengan Mode 2) menyanitasi dengan `clip_duration = end - start` dan membuang cue cacat. Kalau `motion_cues` bukan list → cue diabaikan, klip tetap normal.

### D. Anchor Sync

`snap_motion_cues_to_transcript()` di `backend/main.py` **tidak perlu diubah**: ia sudah membaca `clip.get("motion_cues")` + `anchor_phrase` dan memindahkan cue ke detik kata itu diucapkan (±0.15s). Cue Mode 1 ikut di-snap karena keduanya lewat file override yang sama.

Alur Mode 1 → render (terverifikasi di kode):
`auto_curate_hypit_clip()` → `submit_agent_clips()` → `agent_clips_override.json` → `clips_data["shorts"]` (`backend/main.py:2492` jalur rescue) → `clip.get("motion_cues")` (`backend/main.py:2721`) → snap → `auto_caption_clip(...)` → render service.

---

## 6. Hasil Verifikasi Ringan (Lokal)

| Cek | Perintah | Hasil |
| :--- | :--- | :--- |
| Unit test motion (termasuk Mode 1) | `pytest tests/test_motion_cues.py -q` | ✅ **30 pass / 0 fail** (21 → 30: +5 Mode 1, +2 prompt/parser, +2 penyempurnaan) |
| Regression backend | `pytest tests/test_motion_cues.py tests/test_watch_hook.py tests/test_agent_hook.py tests/test_agent_hook_bridge.py tests/test_phase_rerun.py -q` | ✅ **47 pass**, 1 fail = `test_agent_hook.py::test_publish_and_override` (pre-existing, sudah terbukti `git stash`) |

Cakupan test baru:
- `test_valid_cue_from_groq_reaches_the_override` — cue valid Groq → muncul di `agent_clips_override.json` lengkap dengan `anchor_phrase` + `data`; model sempat menerima timeline `[8.0-20.0]`.
- `test_broken_cues_are_dropped_and_the_clip_survives` — template tak dikenal dibuang, cue overlap dibuang, 1 cue tersisa, klip tetap ada.
- `test_a_cue_payload_that_is_not_a_list_is_ignored` — `motion_cues: "nope"` → diabaikan, klip normal.
- `test_env_flag_turns_the_cue_request_off` — `ENABLE_GROQ_MOTION_CUES=0` → `motion_cues=False` & timeline kosong ke model, tidak ada cue di klip.
- `test_cue_timeline_uses_clip_relative_seconds` — timeline relatif + segmen di luar klip dibuang.
- `test_cue_timeline_keeps_the_tail_of_a_dense_clip` — 20 segmen dengan limit 6 → 6 baris, baris pertama & terakhir tetap ada (ekor klip tidak terpotong).
- `test_prompt_asks_for_cues_and_the_parser_returns_them` — mock HTTP Groq: prompt memuat `motion_cues` + `anchor_phrase` + `stat_compare`, user prompt memuat timeline, cue balik dari parser.
- `test_prompt_cue_count_scales_with_the_clip_length` — 90s → "Return 1-6 cues", 30s → "Return 1-2 cues".
- `test_cue_request_is_left_out_when_not_asked_for` — tanpa `motion_cues=True`, prompt tetap bersih.

> **Belum dijalankan (menuju Google Colab):** uji end-to-end dengan API Groq sungguhan (1 job nyata Mode 1) → cek cue muncul di klip, ter-snap ke detik yang benar, lalu ter-render di layer bawah subtitle.

---

## 7. Definition of Done

- [x] `auto_curate_hypit_clip()` menghasilkan `motion_cues` + `anchor_phrase` saat Groq mengembalikan JSON valid.
- [x] `snap_motion_cues_to_transcript()` di `backend/main.py` otomatis menyinkronkan cue hasil Mode 1 tanpa perubahan tambahan.
- [x] Fallback aman jika Groq mengembalikan cue kosong/invalid (klip tetap terpotong normal).
- [x] Unit test mock di `backend/tests/test_motion_cues.py` lulus (28 pass).
- [ ] Uji end-to-end dengan API Groq sungguhan di Colab (ditunda: butuh API key + pipeline penuh).
