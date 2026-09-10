# PLAN — Fitur Calendar & Social Accounts (Paritas OpusClip) untuk ShortsCraft

> Status: DRAFT — menunggu persetujuan eksekusi.
> Sumber benchmark: eksplorasi langsung UI OpusClip (`https://clip.opus.pro/auto-post/calendar` dan dialog Social accounts) per 2026-09-10.
> Target kode: frontend `B:\Project AI video\ShortsCraft\frontend`, backend `B:\Project AI video\ShortsCraft\backend`.
> Vendor posting: Upload-Post (`https://api.upload-post.com`) — sudah terintegrasi.

---

## 1. Ringkasan Eksekutif

ShortsCraft saat ini punya scheduling **terfragmentasi**: `ScheduleWeekModal` (1 klip/hari berurutan), schedule per-klip di `ResultCard`, dan kalender eksternal Upload-Post yang dibuka di tab baru (`handleOpenCalendar`). Tidak ada kalender native, tidak ada halaman kelola akun sosial.

Plan ini menambahkan 2 tab baru di sidebar, meniru grup **"Post"** milik OpusClip:

| # | Fitur | Tab ID | Sumber Data |
|---|-------|--------|-------------|
| 1 | **Calendar** — grid bulanan task posting terjadwal + wizard "Schedule post" 4 langkah | `calendar` | `GET /api/social/scheduled`, `POST /api/social/post` |
| 2 | **Social Accounts** — kelola akun sosial terhubung (lihat, tambah, filter platform) | `social` | `GET /api/social/user`, `POST /api/social/connect` |

Prinsip (`ponytail`): **backend sudah 90% siap**. Yang benar-benar baru adalah UI kalender, wizard schedule, halaman akun sosial, dan 2 penambahan kecil di backend. Tidak ada vendor baru, tidak ada database baru.

---

## 2. Benchmark OpusClip — Hasil Eksplorasi Fitur

### 2.1 Menu Calendar (`/auto-post/calendar`)

**Layout halaman:**
- Header: judul "Calendar", tombol **Schedule post**, tombol **Upload local video**, dropdown timezone (contoh tampil: `GMT+07`).
- Grid bulanan: kolom Sunday–Saturday, header `September 2026`, tombol navigasi bulan sebelumnya/berikutnya.
- Tanggal hari ini ditandai bullet (• Sep 10). Sel tanggal lain menampilkan tombol `+` (**Add a new scheduler task**) saat hover/aktif.
- Task terjadwal muncul sebagai chip di sel tanggalnya.

**Wizard "Schedule post" (4 langkah, dialog bertumpuk):**

| Langkah | Judul Dialog | Isi |
|---------|--------------|-----|
| 1 | **Select project** | Teks: "Select the project that contains the clip you would like to schedule." Tab sumber (`OpusClip` / `Agent Opus`), dropdown filter `All projects`, tombol `Upload own video`, kartu project (thumbnail, durasi total, judul, masa berlaku mis. "6 days before expiring"). |
| 2 | **Select clip** | Teks: "Select a clip to preview and confirm." Grid kartu klip: thumbnail, durasi (mis. `01:04`), nomor `#1`, judul klip. |
| 3 | **Confirm clip to schedule** | Preview video, **virality score** `97/100` dengan breakdown grade per dimensi: `Hook (A-)`, `Flow (A)`, `Engagement (A)`, `Trend (A)` + 1 kalimat insight AI, lalu **Summary** transkrip/isi klip. Tombol `Select Clip`. |
| 4 | **Schedule post** | Teks: "Select the social accounts you would like to post from. You may select multiple accounts from the same social platforms." Isi: (a) chip akun terpilih + tombol `Add account` + filter `All platforms`; (b) blok caption **AI-generated per akun** dengan tab `Feed`/`Inbox` (khusus TikTok), textbox caption + hashtag otomatis (mis. `#TipsMiliarder #BisnisOnline #MotivasiBisnis #PengusahaMuda #Cuan`), counter karakter `186 / 2,200`, tombol `Trendy hashtag`, `@` mention, `Regenerate post`, preset `Create Default` + chip `Tone`/`Format`/`Mimic`/`Hashtag`, tombol `Regenerate All`, link `See example`, tombol `Edit cover` di thumbnail; (c) footer: `Select time` (date picker — tanggal lampau disabled, pilihan jam `12:00 AM`, switch `Use 24-hr format`, dropdown timezone `GMT+07`) dan tombol `Publish now (Pro)` / `Schedule (Pro)`. |

### 2.2 Menu Social Accounts

Dua dialog berlapis:

1. **"Social account connections"**
   - Dropdown filter `All platforms`.
   - List akun terhubung: avatar + badge platform + username (contoh terlihat: `nbdy`), tombol **Remove** per akun.
   - Tombol **Add account** dan **Close**.
2. **"Add social accounts"** — grid 8 platform:

| Platform | Tipe akun | Badge |
|----------|-----------|-------|
| YouTube | Channel | — |
| TikTok | Feed or Inbox | — |
| Instagram | Business or creator | — |
| Facebook | Page | — |
| X | Profile | — |
| LinkedIn | Personal page or profile | — |
| Pinterest | Profile | **Pro** |
| Bluesky | Profile | **Pro** |

---

## 3. Gap Analysis — OpusClip vs ShortsCraft Saat Ini

| Kemampuan | OpusClip | ShortsCraft sekarang | Aksi |
|-----------|----------|---------------------|------|
| Kalender bulanan task posting | ✅ Native | ❌ Tidak ada (kalender = tab eksternal Upload-Post) | **Bangun** `CalendarPage` |
| Wizard schedule multi-langkah | ✅ 4 langkah | ⚠️ `ScheduleWeekModal` (batch 1 klip/hari, tanpa preview/skor/pilih tanggal bebas) | **Bangun** `SchedulePostModal` |
| List task terjadwal + batal | ✅ | ⚠️ Endpoint `GET/DELETE /api/social/scheduled` **sudah ada tapi belum dipakai frontend** | **Konsumsi** endpoint existing |
| Caption AI per platform + regenerate | ✅ | ⚠️ Caption statis hasil pipeline (`video_description_for_instagram/tiktok`, `video_title_for_youtube_short`) | Fase 1: pakai caption existing. Fase 2: regenerate via LLM |
| Virality score di konfirmasi klip | ✅ Hook/Flow/Engagement/Trend | ⚠️ Tidak ada skor setara di data klip | Fase 1: tampilkan metadata klip yang ada. Fase 2 opsional |
| Kelola akun sosial (list/remove) | ✅ Native | ⚠️ Hanya indikator titik terhubung di `UserProfileSelector` + redirect branded page | **Bangun** `SocialAccountsPage` |
| Tambah akun | ✅ 8 platform | ⚠️ `POST /api/social/connect` → branded Upload-Post page (3 platform: tiktok/instagram/youtube) | Fase 1: 3 platform via existing. Fase 2: verifikasi dukungan vendor untuk platform lain |
| Publish now (immediate) | ✅ | ✅ `POST /api/social/post` tanpa `scheduled_date` | Sudah ada |
| Multi-akun platform sama | ✅ | ⚠️ BYOK bisa multi-profile; managed 1 profile per user | Dokumentasikan batasan |
| Upload local video sebagai sumber | ✅ | ❌ (sumber = job klip) | Fase 2 (butuh endpoint upload mandiri) |

---

## 4. Arsitektur & Ownership

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ BROWSER  http://localhost:5175  (ShortsCraft/frontend, Vite + React 18)  │
│                                                                          │
│  App.jsx (activeTab)                                                     │
│   ├─ Sidebar: grup nav baru "PUBLISH"                                    │
│   │    ├─ Calendar      → <CalendarPage/>        [BARU]                  │
│   │    └─ Social Accounts → <SocialAccountsPage/> [BARU]                 │
│   ├─ <SchedulePostModal/>  wizard 4 langkah      [BARU]                  │
│   └─ <AddAccountModal/>    pilih platform        [BARU]                  │
└───────────────┬──────────────────────────────────────────────────────────┘
                │ apiFetch/apiJson (lib/api.js) + Bearer auth (managed)
                ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ BACKEND  FastAPI :8001  (ShortsCraft/backend/app.py)                     │
│                                                                          │
│  EXISTING (dipakai ulang, tanpa perubahan perilaku):                     │
│   POST /api/social/post            → buat/jadwalkan post                 │
│   GET  /api/social/user            → daftar profile + platform terhubung │
│   GET  /api/social/scheduled       → task terjadwal milik profile caller │
│   DELETE /api/social/scheduled/{id}→ batalkan 1 task                     │
│   POST /api/social/connect         → URL branded connect (managed)       │
│   GET  /api/social/analytics/*     → metrik (sudah dipakai AccountPage)  │
│                                                                          │
│  TAMBAHAN KECIL:                                                         │
│   GET /api/social/scheduled  → param opsional ?from=&to= (filter tanggal)│
│   GET /api/social/user       → sertakan detail social_accounts           │
│                                  (avatar, display_name) dari vendor      │
└───────────────┬──────────────────────────────────────────────────────────┘
                │ httpx + Authorization: Apikey ***
                ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ UPLOAD-POST API  https://api.upload-post.com                             │
│  /api/upload · /api/uploadposts/users · /api/uploadposts/schedule        │
│  /api/uploadposts/post-analytics/cached · generate-jwt (connect page)    │
└──────────────────────────────────────────────────────────────────────────┘
```

Port referensi (`AGENTS.md`): frontend dev `5175`, backend `8001`. Tidak ada port baru.

---

## 5. Spesifikasi Fitur A — Tab Calendar

### 5.1 Navigasi

Di `App.jsx`:
- Tambah grup nav baru setelah `mainNavItems` (atau section terpisah "PUBLISH" mengikuti pola grup OpusClip "Post"):
  - `{ id: 'calendar', icon: Calendar, label: 'Calendar', short: 'calendar' }`
  - `{ id: 'social', icon: Share2, label: 'Social Accounts', short: 'social' }`
- Kedua tab **hanya aktif untuk managed user** (cloud). Self-host BYOK tetap bisa melihat Calendar jika `uploadPostKey` terisi; Social Accounts menampilkan CTA ke Settings.
- Tab masuk `INCLUDED_TOOL_TABS`/gate plan mengikuti kebijakan social posting yang sudah ada (paid-only di cloud → free user melihat upsell, bukan data).

### 5.2 Komponen Baru

| File (baru) | Tanggung Jawab |
|-------------|----------------|
| `src/components/CalendarPage.jsx` | Grid bulanan, load & render task, buka wizard/detail task |
| `src/components/SchedulePostModal.jsx` | Wizard 4 langkah (pilih project → klip → konfirmasi → schedule) |
| `src/components/SocialAccountsPage.jsx` | List akun terhubung, filter platform, Add account |
| `src/components/AddAccountModal.jsx` | Grid platform (3 platform fase 1) → panggil connect URL |
| `src/components/ui/CalendarGrid.jsx` (opsional) | Grid bulanan generik jika dipakai >1 tempat — **jangan dibuat kalau hanya dipakai sekali** (`ponytail`) |

### 5.3 Perilaku CalendarPage

1. **Load:** `GET /api/social/scheduled` → `{ profile_username, scheduled_posts: [...] }`. Map tiap row ke sel tanggal berdasar `scheduled_date` (ISO-8601 dari Upload-Post).
2. **Grid:** 7 kolom (Sun–Sat), mulai Minggu; hari di luar bulan abu-abu; hari ini di-highlight (bullet, seperti OpusClip); tanggal lampau tidak bisa menerima task baru.
3. **Chip task** di sel: ikon platform (TikTok/IG/YT), jam, judul klip, status. Lebih dari 3 task → `+N more`.
4. **Klik chip** → popover detail: caption, akun tujuan, tombol **Cancel post** → `DELETE /api/social/scheduled/{job_id}` → refresh grid. Konfirmasi sebelum delete.
5. **Klik `+` pada sel** → buka `SchedulePostModal` dengan tanggal terisi.
6. **Tombol "Schedule post"** di header → `SchedulePostModal` tanpa tanggal preset.
7. **Timezone selector** di header: reuse konstanta `TIMEZONES` dari `ScheduleWeekModal.jsx` (pindah ke `src/lib/timezones.js` agar tidak duplikat).
8. **Refresh:** tombol refresh manual + refetch setelah aksi schedule/cancel. **Tidak ada polling otomatis** — rate limit analytics backend 60/jam (`ANALYTICS_PER_HOUR`) harus dijaga.

### 5.4 Perilaku SchedulePostModal (wizard 4 langkah)

| Langkah | Sumber data ShortsCraft | Catatan |
|---------|------------------------|---------|
| 1. Pilih project | State `results` sesi aktif + `HistoryTab` (job selesai). Fallback: `Upload own video` = Fase 2 (butuh endpoint baru) — di Fase 1 tombol ini disembunyikan. | Kartu: thumbnail, durasi total, judul, jumlah klip |
| 2. Pilih klip | `results.clips` / klip dari job terpilih | Kartu: thumbnail, durasi, `#N`, judul |
| 3. Konfirmasi | Metadata klip: judul, deskripsi, durasi, subtitle | Fase 1: tanpa virality score (data tidak ada). Tampilkan preview `<video>` |
| 4. Schedule | Akun: `GET /api/social/user` → pilih 1+ profile. Caption: prefill dari `video_description_for_instagram` / `video_description_for_tiktok` / `video_title_for_youtube_short` + hashtag klip. Waktu: date picker (lampau disabled) + jam + switch 24-hr + timezone. | Tombol **Schedule** → `POST /api/social/post` dengan `scheduled_date`+`timezone`; tombol **Publish now** → tanpa `scheduled_date` |

**Batas karakter per platform** (konstanta di modal, tampil sebagai counter `x / max`):

| Platform | Field | Batas |
|----------|-------|-------|
| TikTok | caption | 2 200 |
| Instagram (Reels) | caption | 2 200 |
| YouTube | title / description | 100 / 5 000 |

**Payload ke `POST /api/social/post`** (kontrak existing, tidak berubah):

```json
{
  "job_id": "<job klip>",
  "clip_index": 0,
  "platforms": ["tiktok", "instagram", "youtube"],
  "title": "…",
  "description": "…",
  "scheduled_date": "2026-09-11T12:00:00",
  "timezone": "Asia/Bangkok",
  "user_id": "<profile username — diabaikan untuk managed, server pakai profile milik caller>"
}
```

Catatan perilaku backend existing yang harus dipertahankan:
- Managed: `resolve_upload_post` memaksa profile milik caller; `api_key`/`user_id` dari body diabaikan.
- `post_mode` TikTok memakai `TIKTOK_POST_MODE` (feed, bukan draft) — `TikTokDraftNotice.jsx` tetap berlaku.
- Instagram dikirim sebagai `media_type: REELS`; YouTube `privacyStatus: public`.

### 5.5 Penambahan Backend (minimum)

1. `GET /api/social/scheduled` — tambah param opsional `from` / `to` (YYYY-MM-DD) agar UI bulanan tidak menarik seluruh antrean. Filter tetap **setelah** filter `profile_username` (multi-tenant, pola `_scheduled_posts_for` — jangan "disederhanakan").
2. `GET /api/social/user` — saat memetakan `social_accounts`, sertakan detail non-secret: `{"platform": {"connected": true, "display_name": …, "avatar_url": …}}` untuk dipakai kartu akun. Jangan pernah meneruskan token vendor.

Tidak ada endpoint, tabel, atau dependency baru lain di Fase 1.

---

## 6. Spesifikasi Fitur B — Tab Social Accounts

### 6.1 Perilaku SocialAccountsPage

1. **Load:** `GET /api/social/user` → kartu per profile + platform terhubung (avatar, display name, badge platform).
2. **Filter platform** (dropdown `All platforms` / TikTok / Instagram / YouTube) — filter client-side.
3. **Add account:**
   - Managed: tombol `Add account` → `POST /api/social/connect` → redirect same-tab ke `access_url` (branded Upload-Post page, pola existing `handleConnectSocials`). Setelah kembali (`/#/account?connected=1` pola existing → sesuaikan redirect ke `#/social`), refetch daftar.
   - Self-host BYOK: CTA ke Settings (isi `X-Upload-Post-Key`), lalu connect page vendor.
4. **Remove/disconnect:** Fase 1 **tidak ada remove native** — tombol `Manage` membuka branded connect page (kelola koneksi di sana). Remove native menunggu verifikasi endpoint disconnect Upload-Post (lihat §9 Risiko). **Jangan mengarang endpoint vendor.**
5. **Empty state:** "Belum ada akun terhubung. Hubungkan TikTok, Instagram, atau YouTube untuk mulai menjadwalkan posting." + CTA Add account.
6. **Platform grid di AddAccountModal (Fase 1):** YouTube (Channel), TikTok (Feed or Inbox), Instagram (Business/creator) — sesuai `CONNECT_PLATFORMS` di `cloud/social_profiles.py`. Platform OpusClip lain (Facebook, X, LinkedIn, Pinterest, Bluesky) = Fase 2, tergantung dukungan Upload-Post (verifikasi docs sebelum klaim).

### 6.2 Integrasi Existing yang Disentuh

| File | Perubahan |
|------|-----------|
| `App.jsx` | Nav item baru, render 2 tab baru, pindahkan `handleOpenCalendar` → digantikan tab Calendar native (hapus tombol lama di Settings setelah tab live) |
| `ScheduleWeekModal.jsx` | **Tetap ada** (dipakai dari hasil clip). Ekstrak `TIMEZONES` ke `src/lib/timezones.js` untuk reuse. Setelah Calendar live, pertimbangkan deprekasi — jangan dihapus di Fase yang sama |
| `AccountPage.jsx` → `SocialAnalyticsCard` | Tetap. Tambah link "Lihat kalender" ke tab `calendar` (opsional) |

---

## 7. Keamanan & Multi-Tenancy (wajib, tidak boleh dikorbankan)

1. **Tenant isolation:** semua baca/cancel scheduled post wajib lewat filter `profile_username` milik caller (`_scheduled_posts_for`). Cancel milik orang lain = `404` (pola existing, bukan `403`).
2. **Vendor key tidak pernah ke client.** Frontend hanya bicara ke backend ShortsCraft.
3. **Rate limit:** polling kalender dilarang; refresh manual + refetch-on-action. Endpoint analytics tetap dalam bucket `ANALYTICS_PER_HOUR = 60`.
4. **Free plan:** endpoint social mengembalikan `402 no_plan` — UI Calendar/Social menampilkan upsell plan, bukan error mentah.
5. **Validasi input:** `scheduled_date` harus ISO-8601 dan tidak di masa lampau (validasi frontend; backend tetap memvalidasi). `platforms` whitelist `tiktok|instagram|youtube`.
6. **Tidak ada secret** diminta lewat chat; BYOK tetap lewat input Settings yang sudah ada.

---

## 8. Milestone & Estimasi

| Fase | Isi | Estimasi |
|------|-----|----------|
| **Fase 1 — MVP** (1 sesi kerja) | Nav grup PUBLISH; `CalendarPage` (grid + load + cancel); `SchedulePostModal` 4 langkah (sumber = job existing); `SocialAccountsPage` + `AddAccountModal` (3 platform, managed); backend: param `from/to` + detail `social_accounts` | ± 3–4 jam kerja |
| **Fase 2** | Caption regenerate via LLM (endpoint `/api/social/caption` baru), upload local video sebagai sumber schedule, disconnect native (setelah verifikasi vendor), platform tambahan (Facebook/X/LinkedIn/…), virality score di langkah konfirmasi | ± 1 sesi per item |
| **Fase 3** | Notifikasi status post (sukses/gagal vendor), auto-refresh aman, sinkronisasi `ScheduleWeekModal` → kalender | sesuai kebutuhan |

---

## 9. Risiko & Hal yang Wajib Diverifikasi

| Risiko | Mitigasi |
|--------|----------|
| Endpoint **disconnect** akun di Upload-Post belum terverifikasi ada | Fase 1 pakai branded connect page untuk kelola; verifikasi docs `docs.upload-post.com` sebelum Fase 2 |
| Dukungan platform tambahan (Facebook/X/LinkedIn/Pinterest/Bluesky) di Upload-Post belum dikonfirmasi | Jangan klaim di UI sebelum verifikasi; `CONNECT_PLATFORMS` hanya diubah setelah yakin |
| Struktur `scheduled_posts` vendor bisa berubah (parsing existing: `scheduled_posts` / `data`) | Parser tetap defensif seperti `_scheduled_posts_for` sekarang |
| `scheduled_date` vendor timezone semantics (naive local + IANA) | Ikuti kontrak existing `ScheduleWeekModal` (local ISO + `timezone` IANA); uji dengan `Asia/Bangkok` (GMT+7) |
| Tab baru memicu polling tak terkendali | Dilarang polling; refresh manual + on-action |

---

## 10. Acceptance Criteria

**Calendar:**
1. Tab Calendar tampil di sidebar (desktop rail, mobile drawer, bottom bar) dan hanya untuk user yang berhak (managed / BYOK dengan key).
2. Grid bulanan menampilkan task terjadwal dari `GET /api/social/scheduled` pada sel tanggal yang benar (uji timezone GMT+7).
3. Wizard 4 langkah selesai → `POST /api/social/post` sukses → task muncul di kalender tanpa reload penuh.
4. Cancel task → hilang dari grid; task milik tenant lain tidak terlihat dan tidak bisa dibatalkan (404).
5. Tanggal lampau tidak bisa dipilih; counter karakter per platform aktif.

**Social Accounts:**
6. Tab menampilkan akun terhubung (avatar, nama, badge platform) dari `GET /api/social/user`.
7. Add account (managed) → redirect branded page → kembali → daftar ter-refresh menampilkan platform baru.
8. Filter platform berfungsi; empty state tampil untuk akun kosong.
9. Free user melihat upsell (`402 no_plan` ditangani rapi), bukan error mentah.

**Umum:**
10. `npm run build` (frontend) dan test backend terkait lulus tanpa error baru.
11. Tidak ada perubahan pada kontrak endpoint existing yang memecah `ResultCard` / `ScheduleWeekModal` / `SocialAnalyticsCard`.

---

## 11. Validasi yang Akan Dijalankan (setelah persetujuan)

1. Backend: `pytest` fokus test social (scheduled list tenant-filter, cancel ownership, post dengan `scheduled_date`) di venv backend.
2. Frontend: `npm run build` + lint di `ShortsCraft/frontend`.
3. Manual E2E: schedule 1 klip ke TikTok untuk besok 12:00 GMT+7 → cek muncul di kalender → cancel → cek hilang.
4. Cek multi-tenant: 2 akun managed tidak saling melihat task.

---

## 12. Out of Scope (Fase 1)

- Analytics tab terpisah (sudah tercakup `SocialAnalyticsCard` di Account).
- Publishing ke platform di luar Upload-Post.
- Upload local video sebagai sumber schedule.
- Caption AI regenerate.
- Perubahan pada `openshorts/dashboard` (submodule — dilarang diedit langsung).

---

## Skill Direncanakan (dibaca saat eksekusi)

- ❌ [frontend-patterns] — pola komponen React 18 / state wizard
- ❌ [api-design] — kontrak param `from/to` + response detail akun
- ❌ [ui-ux-pro-max] — kalender grid & modal mengikuti bahasa desain Nordic Glacier existing

Skill dasar `caveman` / `ponytail` / `i-have-adhd` sudah aktif sesi ini.
