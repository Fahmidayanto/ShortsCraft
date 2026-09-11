# TDD Evidence — Semantic Clip Boundaries

## Source Plan

- `docs/plan.md`
- Branch: `fix/semantic-clip-boundaries`
- Base branch: `main`

## User Journey

Sebagai pengguna Clip Generator, saya ingin setiap clip dimulai pada konteks yang dapat dipahami dan berakhir setelah payoff/kesimpulan selesai, sehingga hasil video tetap informatif tanpa harus menonton bagian sumber sebelum atau sesudahnya.

## Implementation Summary

Pipeline transcript-driven sekarang memperlakukan timestamp LLM sebagai anchor, lalu:

1. Membentuk semantic units dari punctuation dan silence gap.
2. Menyelaraskan anchor dengan `opening_quote` dan `closing_quote` verbatim dari LLM.
3. Memperluas boundary hanya dengan semantic unit utuh.
4. Memakai natural lead/tail silence untuk memenuhi durasi sebelum menambahkan kalimat lain.
5. Menolak candidate yang tetap menggantung atau tidak dapat memenuhi batas durasi.
6. Mencatat repair/rejection diagnostics sebelum ranking dan rendering.

## RED / GREEN Evidence

| Stage | Commit / command | Evidence |
|---|---|---|
| RED | `a7e8f9c test: add semantic clip boundary regressions` | Import gagal karena `build_semantic_units` dan `resolve_clip_boundaries` belum tersedia |
| GREEN | `eac1c23 fix: resolve clips on semantic transcript boundaries` | Regression fixture dan semantic resolver tests lulus |
| Prompt contract | `26e7920 fix: explicit complete_thought rules in DETAIL_PROMPT_TEMPLATE` | Structured schema meminta opening/closing quote, core message, payoff, dan complete thought |
| RED follow-up | `python -m unittest discover -s tests -p test_clip_selection.py -v` | Quote alignment dan terminal-pronoun cases gagal terhadap implementasi sebelumnya |
| GREEN follow-up | `4453567 fix: align semantic cuts with grounded transcript quotes` | 15 clip-selection tests lulus |

## Test Specification

| # | Guarantee | Test target | Type | Result |
|---:|---|---|---|---|
| 1 | Punctuation membentuk semantic sentence units | `test_builds_units_from_sentence_punctuation` | Unit | PASS |
| 2 | Silence menjadi fallback saat punctuation hilang | `test_uses_silence_when_transcript_has_no_punctuation` | Unit | PASS |
| 3 | Empat ending terpotong dari output lama diperluas sampai selesai | `test_latest_clips_expand_to_complete_sentence_boundaries` | Regression | PASS |
| 4 | Start anchor pada lead-in memilih kalimat berikutnya | `test_start_anchor_lead_in_selects_the_upcoming_sentence` | Unit | PASS |
| 5 | End anchor pada tail memilih kalimat sebelumnya | `test_end_anchor_tail_selects_the_previous_sentence` | Unit | PASS |
| 6 | Clip yang sudah valid tidak berubah | `test_preserves_a_clip_already_on_complete_boundaries` | Unit | PASS |
| 7 | Dangling ending tanpa kelanjutan ditolak | `test_rejects_dangling_end_when_no_completion_exists` | Unit | PASS |
| 8 | Terminal sentence seperti `diri lu.` tidak dianggap menggantung | `test_terminal_pronoun_is_a_complete_sentence_not_a_dangling_end` | Regression | PASS |
| 9 | Complete thought yang melebihi maksimum tidak dipotong paksa | `test_rejects_one_incomplete_unit_that_exceeds_maximum_duration` | Unit | PASS |
| 10 | Satu candidate invalid tidak menggagalkan candidate lain | `test_resolves_valid_candidates_and_drops_only_invalid_candidate` | Integration | PASS |
| 11 | Grounded quotes mengalahkan angka timestamp kasar LLM | `test_candidate_boundaries_follow_grounded_quotes_not_rough_llm_numbers` | Regression | PASS |
| 12 | Natural lead/tail dapat memenuhi minimum tanpa kalimat tambahan | `test_natural_lead_and_tail_can_satisfy_minimum_without_extra_sentence` | Regression | PASS |
| 13 | Detail schema menyimpan evidence complete thought | `test_detail_schema_captures_complete_thought_evidence` | Contract | PASS |
| 14 | Prompt mengutamakan completeness daripada jumlah | `test_detail_prompt_prioritizes_complete_thought_over_clip_count` | Contract | PASS |

## Validation Commands and Results

### Critical path

```text
docker compose exec -T backend python -m unittest discover -s tests -p test_clip_selection.py -v
Result: 15 passed

docker compose exec -T backend python -m unittest discover -s tests -p test_llm_backend.py -v
Result: 6 passed
```

### Backend regression suite

Seluruh file unittest dijalankan satu per satu di container:

```text
test_clip_selection.py: 15 passed
test_dynamic_captions.py: 7 passed
test_hook_headline.py: 2 passed
test_llm_backend.py: 6 passed
test_password_auth.py: 2 passed
test_side_punch.py: 3 passed
test_studio_cancel.py: 1 passed
test_tracking_telemetry.py: 4 passed melalui standard-library invocation
Total: 40 passed
```

`test_tracking_telemetry.py` memerlukan pytest, sedangkan image backend tidak memasang pytest. Keempat fungsi test tetap dijalankan di container dengan dependency import/skip shim minimal; semuanya PASS. Tidak ada kode produksi yang diubah untuk mengatasi perbedaan test runner ini.

### Coverage

Container tidak memiliki package `coverage.py`. Standard-library `trace` digunakan untuk jalur kritis:

```text
python -m trace --count --summary ... unittest discover -p test_clip_selection.py
clip_selection: 249 executable traced lines, 100% pada run tersebut
test_clip_selection: 175 executable traced lines, 100% pada run tersebut
```

### Runtime health

```text
GET http://localhost:8001/health
{"status":"ok"}
```

## Latest Video Evaluation

Output yang diperiksa:

`backend/output/4f648678-fcff-4267-882c-68f949f1785b/`

### Existing rendered files

| Clip | Rendered duration | Existing boundary assessment |
|---:|---:|---|
| 1 | 74.1 s | Start dan ending lengkap |
| 2 | 69.5 s | Ending lengkap, tetapi mulai sekitar 9 detik sebelum declared `opening_quote` |
| 3 | 77.8 s | Ending lengkap, tetapi false dangling repair membuat overlap dengan Clip 4 |
| 4 | 63.4 s | Lengkap, dengan overlap sekitar 3.18 detik terhadap Clip 3 |
| 5 | 86.9 s | Sampai akhir source video dan closing thought lengkap |

### Re-resolution menggunakan final branch code

Tanpa memanggil LLM ulang, metadata yang sama disimulasikan melalui resolver final:

| Clip | Final simulated range | Duration | Closing boundary |
|---:|---:|---:|---|
| 1 | 0.000–74.070 | 74.070 s | Kalimat highlight media sosial selesai |
| 2 | 64.130–124.410 | 60.280 s | Payoff `bensin` selesai |
| 3 | 451.012–525.732 | 74.720 s | Tanggung jawab terhadap diri sendiri selesai |
| 4 | 528.772–588.952 | 60.180 s | Momentum dapat berubah cepat selesai |
| 5 | 781.348–868.264 | 86.916 s | Source ending `hidup lu itu belum selesai` |

Hasil simulasi menghilangkan overlap Clip 3/4 dan menyelaraskan semua start/end dengan quote yang dipilih LLM. Clip 1/2 masih berbagi sekitar 9.94 detik karena satu kalimat dipakai sebagai kesimpulan Clip 1 sekaligus konteks wajib Clip 2; kedua clip membawa core message dan payoff yang berbeda.

## Known Gaps

- Existing MP4 pada output terbaru dibuat sebelum commit `4453567`; file tersebut tidak ditulis ulang otomatis.
- Satu full end-to-end rerun diperlukan untuk memvalidasi output render final dengan quote alignment aktif.
- Overlap lintas clip yang masih diperlukan untuk konteks belum dihapus secara paksa agar standalone quality tidak turun.
- Backend test image sebaiknya memiliki dependency test terpisah (`pytest`, `coverage.py`) pada pekerjaan infrastructure berikutnya.

