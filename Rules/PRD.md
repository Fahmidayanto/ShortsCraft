# PRD ShortsCraft SaaS Indonesia

Versi: 1.0  
Tanggal: 2026-09-06  
Status: siap ditinjau pemilik produk  
Pasar awal: Indonesia  
Model bisnis: subscription bulanan IDR + kuota + add-on credit  
Dokumen terkait: `plan.md`, `docs/shortscraft-saas-indonesia-mindmap.jpg`

## 1. Ringkasan Produk

ShortsCraft SaaS Indonesia adalah layanan berlangganan yang memberi pengguna akses siap pakai ke engine ShortsCraft tanpa memasang Docker, mengelola server, atau membawa API key utama. Pengguna membuat akun, memilih paket, membayar melalui payment gateway otomatis, lalu memakai kuota untuk membuat dan mengelola konten video.

Kemampuan produksi video yang sudah ada di ShortsCraft dipertahankan. Pekerjaan produk berfokus pada lapisan SaaS: identitas pengguna, pembayaran, subscription, entitlement, kuota, kepemilikan project, penyimpanan privat, billing self-service, notifikasi, admin, dan observability.

Janji produk:

> Ubah rekaman, ide, atau halaman produk menjadi konten video siap ditinjau dan dipublikasikan, melalui layanan berbahasa Indonesia dengan pembayaran rupiah dan biaya yang jelas.

## 2. Tujuan dan Ukuran Keberhasilan

### 2.1 Tujuan

| ID | Tujuan |
| --- | --- |
| OBJ-01 | Pengunjung dapat menjadi pelanggan aktif tanpa bantuan admin. |
| OBJ-02 | Pelanggan aktif dapat menghasilkan output pertama dalam 24 jam setelah membayar. |
| OBJ-03 | Biaya AI, render, storage, dan bandwidth terkendali melalui kuota. |
| OBJ-04 | Semua job, file, invoice, dan penggunaan terikat pada pemilik yang benar. |
| OBJ-05 | Operator dapat menangani pembayaran dan job gagal dari satu panel admin. |

### 2.2 North Star dan metrik

North Star:

> Jumlah pelanggan berbayar yang berhasil membuat dan mengunduh output pertama dalam 24 jam setelah pembayaran.

| Metrik | Definisi | Target validasi awal |
| --- | --- | --- |
| Checkout conversion | Checkout sukses / checkout dibuat | Diukur setelah 100 checkout |
| Paid activation | Pelanggan yang memulai job pertama / pelanggan baru | Minimal 60% |
| First-job success | Job pertama sukses / job pertama dimulai | Minimal 85% |
| Time to first value | Median dari pembayaran sampai download pertama | Kurang dari 30 menit untuk input pendek |
| Gross margin | Pendapatan dikurangi biaya variabel / pendapatan | Minimal 50% saat pilot |
| Monthly churn | Subscription berhenti / subscription aktif awal periode | Baseline dibuat setelah 3 bulan |
| Quota accuracy | Selisih ledger dengan pemakaian aktual | Tidak ada double charge |
| Billing support rate | Tiket billing / pelanggan aktif | Diukur setiap bulan |

## 3. Pengguna dan Peran

| Peran | Kebutuhan utama | Akses |
| --- | --- | --- |
| Pengunjung | Memahami manfaat, fitur, harga, dan contoh hasil | Landing, pricing, FAQ, login |
| User tanpa paket | Memilih paket dan menyelesaikan pembayaran | Akun, pricing, checkout, billing |
| Pelanggan aktif | Membuat, mengedit, mengunduh, dan mempublikasikan video | Fitur sesuai entitlement dan kuota |
| Pelanggan grace/past due | Memperbaiki metode bayar dan melihat data lama | Billing dan project lama; job baru mengikuti aturan status |
| Admin/support | Menangani user, payment event, subscription, penggunaan, dan job | Admin panel dengan audit log |

Target awal tetap luas, tetapi komunikasi landing page memakai use case: kreator, podcaster, editor, UMKM, marketing, dan agensi kecil.

## 4. Prinsip Scope

### 4.1 Klasifikasi pekerjaan

| Label | Arti |
| --- | --- |
| EXISTING-CORE | Sudah tersedia di ShortsCraft inti dan dipakai ulang. |
| ADAPT | UI atau alur sudah terlihat di repo, tetapi perlu dihubungkan ke SaaS layer independen. |
| NEW-SAAS | Harus dibangun untuk produk berlangganan. |
| LATER | Tidak masuk MVP berbayar pertama. |

### 4.2 Batas lisensi

Root `LICENSE` memberi lisensi MIT untuk bagian di luar direktori `cloud/`. `cloud/LICENSE` melarang penggunaan paket `cloud/` atau turunannya sebagai SaaS berbayar pihak ketiga tanpa perjanjian tertulis.

Kebijakan tetap:

1. Gunakan ShortsCraft core di luar `cloud/` sebagai engine produksi.
2. Bangun backend SaaS independen untuk login, billing, subscription, quota, dan tenancy.
3. Komponen UI di luar `cloud/` boleh diadaptasi sesuai lisensi root, setelah dependensinya dipisahkan.
4. Jangan menyalin implementasi backend dari `cloud/` ke layanan publik.
5. Jalur alternatif hanya melalui perjanjian komersial tertulis dengan pemegang hak.

## 5. Cakupan Fitur Produk

### 5.1 Fitur ShortsCraft yang dipakai ulang

| Area | Kemampuan saat ini | Status PRD | Catatan integrasi SaaS |
| --- | --- | --- | --- |
| Clip input | Upload file atau URL video | EXISTING-CORE | Tambahkan owner, validasi paket, estimasi, dan reserve kuota sebelum submit. |
| Clip control | Target jumlah klip, durasi minimum/maksimum | EXISTING-CORE | Batas maksimum mengikuti paket. |
| Output format | Vertikal, horizontal, dan square | EXISTING-CORE | Entitlement dapat membatasi format/preset bila diperlukan. |
| Moment detection | Transkripsi, scene detection, analisis momen dengan Gemini | EXISTING-CORE | API key dikelola server pada paket managed. |
| Reframing | Face tracking, general/blur, split, screencast, active speaker, inset, punch-in | EXISTING-CORE | Catat biaya render ulang. |
| Subtitle | Word-level subtitle, style subtitle, tambah/hapus subtitle | EXISTING-CORE | Bahasa Indonesia menjadi preset awal. |
| Clip editor | Trim, extend, split, delete, reorder, undo/redo, word snapping | EXISTING-CORE | Semua save harus terikat owner project. |
| Manual reframe | Pengaturan framing per scene | EXISTING-CORE | Rerender mengikuti aturan kuota. |
| Enhancement | Hook overlay, AI effects, translation, dubbing ElevenLabs | EXISTING-CORE | Fitur mahal memakai credit terpisah. |
| Download | Download clip dan ZIP semua hasil | EXISTING-CORE | Ganti akses file publik dengan owner check atau signed URL. |
| AI Shorts/UGC | Analisis URL/deskripsi, script, actor, voice, lip-sync, B-roll, composite | EXISTING-CORE | Aktif bagi subscriber yang memiliki AI credit. |
| UGC Gallery | Gallery video/avatar dan halaman video SEO | EXISTING-CORE | Publikasi harus opt-in; project user default private. |
| YouTube Studio | Analisis, judul, thumbnail, deskripsi/chapter, publish | EXISTING-CORE | Masuk entitlement Creator/Pro. |
| Social publishing | Publish/schedule lewat Upload-Post ke platform yang didukung | EXISTING-CORE | Koneksi sosial per user dan credential terenkripsi. |
| Automation | REST API, MCP, webhook status, async queue/progress | EXISTING-CORE | API key pelanggan masuk fase setelah MVP. |
| Storage | S3 opsional dan output lokal | EXISTING-CORE | Produksi wajib storage privat dan retention per paket. |

### 5.2 Fitur SaaS yang perlu ditambahkan

| Area | Kebutuhan | Status | Prioritas |
| --- | --- | --- | --- |
| Identity | Login email magic link, Google OAuth, session, logout | NEW-SAAS | P0 |
| Onboarding | Persetujuan syarat, tujuan penggunaan, bahasa, masuk pricing | NEW-SAAS | P0 |
| Plan catalog | Paket, harga IDR, kuota, concurrency, retention, entitlement | NEW-SAAS | P0 |
| Checkout | Membuat subscription session Xendit dan redirect hosted checkout | NEW-SAAS | P0 |
| Payment webhook | Verifikasi, idempotency, aktivasi, renewal, retry, failed, refund | NEW-SAAS | P0 |
| Entitlement | Server-side guard untuk job, edit, render, publish, dan download | NEW-SAAS | P0 |
| Metering | Estimasi, reserve, commit, release, wallet credit | NEW-SAAS | P0 |
| Tenancy | Owner untuk job, project, file, social profile, dan invoice | NEW-SAAS | P0 |
| History | Daftar project, status, pemakaian, reopen, download | ADAPT | P0 |
| Billing center | Paket, usage, invoice, upgrade, cancel, dan perbaikan pembayaran | ADAPT | P0 |
| Notifications | Email aktivasi, renewal gagal, kuota rendah, job selesai/gagal | NEW-SAAS | P1 |
| Admin | User lookup, subscription, ledger, job, adjustment, suspension | NEW-SAAS | P1 |
| Analytics | Funnel signup, checkout, activation, usage, churn, cost | NEW-SAAS | P1 |
| Team workspace | Seat, role anggota, folder klien, approval link | LATER | P2 |
| Public API keys | API key scoped, rate limit, MCP hosted per user | LATER | P2 |

## 6. Paket dan Entitlement

Harga dan angka kuota menjadi konfigurasi bisnis, bukan hard-code. Nilai final ditetapkan setelah benchmark biaya minimal 20 job nyata.

| Paket | Pengguna | Entitlement default | Batas utama |
| --- | --- | --- | --- |
| Starter | Kreator/UMKM yang baru mulai | Clip Generator, editor, subtitle, download | Kuota rendah, 1 job aktif, retention pendek |
| Creator | Kreator rutin dan podcaster | Semua Starter, YouTube Studio, social publish/schedule | Kuota sedang, 2 job aktif, retention menengah |
| Pro | Editor freelance dan produksi volume tinggi | Semua Creator, priority queue, batas lebih besar | Kuota tinggi, 3 job aktif, retention panjang |
| AI Credit Add-on | Subscriber aktif | AI Shorts, dubbing, actor, lip-sync, generative media | Saldo berkurang per operasi mahal |
| Agency | Tim/agensi | Seat, client workspace, approval | LATER; contact sales saat MVP |

Aturan paket:

1. MVP tidak menjanjikan unlimited processing.
2. Kuota utama dihitung dari menit video sumber yang dibulatkan ke atas.
3. Rerender ringan dapat memakai allowance; operasi provider berbayar selalu memakai credit.
4. Upgrade berlaku setelah pembayaran terkonfirmasi; downgrade berlaku periode berikutnya.
5. Entitlement selalu diperiksa server, bukan hanya menyembunyikan tombol di frontend.

## 7. User Journey End-to-End

### 7.1 Discover dan signup

| Tahap | Aksi user | Respons sistem | Keadaan akhir |
| --- | --- | --- | --- |
| Landing | Membuka situs | Menampilkan manfaat, contoh, use case, pricing IDR, FAQ | Visitor |
| Sign up | Memilih Google atau memasukkan email | OAuth redirect atau mengirim magic link sekali pakai | Verification pending |
| Verify | Menyetujui Google atau membuka magic link | Membuat user dan session aman | Signed in, no plan |
| Consent | Menyetujui Terms dan Privacy | Menyimpan versi kebijakan dan waktu persetujuan | Eligible for checkout |
| Onboarding | Memilih tujuan utama dan bahasa | Menyimpan preferensi awal | Pricing shown |

### 7.2 Pilih paket dan pembayaran

| Tahap | Aksi user | Respons sistem | Aturan penting |
| --- | --- | --- | --- |
| Pricing | Memilih Starter, Creator, atau Pro | Menampilkan harga, kuota, renewal, pajak/fee jika berlaku | Tidak ada biaya tersembunyi |
| Checkout intent | Klik Berlangganan | Membuat checkout intent unik untuk user dan plan | Cegah subscription aktif ganda |
| Hosted checkout | Dialihkan ke Xendit | User memilih channel recurring yang tersedia pada akun merchant | Daftar channel berasal dari gateway |
| Return | Kembali ke aplikasi | Menampilkan `Memverifikasi pembayaran` | Redirect bukan bukti pembayaran |
| Webhook | Tidak ada aksi user | Backend memverifikasi event lalu mengaktifkan subscription | Akses aktif hanya dari event valid |

Xendit-first dipakai karena menyediakan Subscription, Payment Session/hosted checkout, lifecycle plan, cycle, dan retry. Hanya payment channel yang mendukung merchant-initiated transaction dan sudah aktif pada akun merchant boleh ditawarkan.

### 7.3 Produksi konten

| Tahap | Aksi user | Respons sistem | Aturan kuota |
| --- | --- | --- | --- |
| Pilih workflow | Clip Generator, AI Shorts, atau YouTube Studio | Memeriksa entitlement dan status subscription | Tolak dengan alasan dan CTA yang tepat |
| Beri input | Upload file, URL, deskripsi, atau aset | Validasi format, size, durasi, dan keamanan | Belum memotong kuota |
| Estimasi | Meninjau estimasi biaya | Menampilkan menit/credit, output, dan sisa setelah proses | User harus mengonfirmasi |
| Submit | Memulai job | Reserve kuota atomik dan memasukkan job ke queue | Satu reserve per job |
| Progress | Menunggu/mengubah halaman | Menampilkan stage, persentase, dan estimasi | Refresh tidak membuat job baru |
| Result | Preview, edit, rerender, download, publish | Menyimpan hasil privat dan usage akhir | Commit pemakaian setelah tahap berbayar berhasil |

### 7.4 Renewal, upgrade, cancel, dan expiry

| Peristiwa | Respons produk | Akses |
| --- | --- | --- |
| Renewal sukses | Buat invoice paid, buka periode baru, reset/tambah kuota sesuai kebijakan | Aktif |
| Renewal retrying | Kirim email dan tampilkan banner perbaikan pembayaran | Grace terbatas; job baru mengikuti kebijakan grace |
| Semua retry gagal | Tandai past_due lalu expired sesuai grace period | Billing dan download lama; job baru diblokir |
| Upgrade | Buat pembayaran/plan change; terapkan setelah konfirmasi webhook | Entitlement baru setelah paid |
| Cancel | Nonaktifkan renewal dan simpan `cancel_at_period_end` | Tetap aktif sampai akhir periode |
| Refund/chargeback | Catat event, evaluasi entitlement, saldo, dan abuse | Mengikuti refund policy dan keputusan admin |

## 8. Alur Sistem dan Trust Boundary

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant W as Web App HTTPS :443
    participant S as SaaS API HTTPS :443
    participant X as Xendit API
    participant O as ShortsCraft Core :8000 internal
    participant R as Renderer :3100 internal
    participant D as PostgreSQL
    participant B as Private Object Storage

    U->>W: Login dan pilih paket
    W->>S: POST /api/saas/checkout/session
    S->>X: Create subscription payment session
    X-->>W: Hosted checkout URL
    U->>X: Pilih metode dan bayar
    X->>S: POST /api/saas/webhooks/xendit
    S->>S: Verify, deduplicate, map event
    S->>D: Activate subscription dan grant quota
    W->>S: POST /api/saas/jobs/estimate
    S-->>W: Estimasi dan saldo
    W->>S: POST /api/saas/jobs
    S->>D: Reserve quota dan create owned job
    S->>O: POST /api/process via internal network
    O->>R: Render media
    R-->>O: Output
    O-->>S: Job completed
    S->>B: Store private output
    S->>D: Commit quota dan result metadata
    S-->>W: Signed download URL
```

Trust boundary:

| Surface | Kebijakan |
| --- | --- |
| Internet ke Web/SaaS API | HTTPS, rate limit, validation, CSRF/session protection |
| Xendit ke webhook | Signature/token verification, event allowlist, idempotency |
| SaaS API ke ShortsCraft | Internal network dan service credential; core tidak public |
| SaaS API ke storage | Private bucket, scoped object key, short-lived signed URL |
| Admin | Role admin, MFA yang tersedia, reason wajib, immutable audit log |

## 9. Functional Requirements

### 9.1 Authentication dan akun

| ID | Requirement | Acceptance criteria |
| --- | --- | --- |
| AUTH-01 | User dapat login dengan email magic link | Link sekali pakai, memiliki expiry, dan tidak dapat dipakai ulang. |
| AUTH-02 | User dapat login dengan Google OAuth | Account dengan email sama tidak membuat identitas ganda tanpa aturan linking. |
| AUTH-03 | Session tetap aktif lintas refresh | Cookie `HttpOnly`, `Secure`, `SameSite` sesuai alur; logout mencabut session. |
| AUTH-04 | Endpoint berbayar membutuhkan user valid | Request anonim menerima 401; user tanpa entitlement menerima 403 dengan kode alasan. |
| AUTH-05 | Persetujuan legal tercatat | Versi Terms/Privacy dan timestamp tersimpan sebelum checkout. |
| AUTH-06 | User dapat melihat dan mengubah profil dasar | Nama dan preferensi dapat diubah; email mengikuti aturan verifikasi. |

### 9.2 Plan, checkout, dan pembayaran

| ID | Requirement | Acceptance criteria |
| --- | --- | --- |
| BILL-01 | Catalog paket berasal dari backend | Harga, mata uang, kuota, dan entitlement sama di landing, pricing, checkout, dan invoice. |
| BILL-02 | User memilih paket sebelum checkout | Checkout intent menyimpan user, plan, price version, amount, currency, dan expiry. |
| BILL-03 | Metode pembayaran dipilih melalui hosted checkout | Aplikasi tidak menyimpan detail kartu atau credential pembayaran. |
| BILL-04 | Subscription aktif hanya dari webhook valid | Halaman return tidak dapat mengaktifkan akun. |
| BILL-05 | Webhook idempotent | Event ID unik; pengiriman ulang tidak menambah kuota atau invoice dua kali. |
| BILL-06 | Subscription aktif ganda dicegah | Checkout baru ditolak atau diarahkan ke perubahan paket bila user sudah aktif. |
| BILL-07 | User dapat melihat invoice dan status | Amount, periode, status, tanggal, dan referensi gateway terlihat tanpa payload sensitif. |
| BILL-08 | User dapat cancel renewal | Akses bertahan hingga `current_period_end`; status dan tanggal akhir terlihat. |
| BILL-09 | Upgrade/downgrade mengikuti aturan konsisten | Upgrade setelah paid webhook; downgrade periode berikutnya. |
| BILL-10 | Payment failure dapat dipulihkan | Banner, email, retry state, dan CTA ke hosted recovery tersedia. |

### 9.3 Entitlement, quota, dan credit

| ID | Requirement | Acceptance criteria |
| --- | --- | --- |
| QUOTA-01 | Sistem menghitung estimasi sebelum job | User melihat unit, estimasi debit, saldo saat ini, dan saldo setelah job. |
| QUOTA-02 | Submit melakukan reserve atomik | Dua request paralel tidak dapat memakai saldo yang sama. |
| QUOTA-03 | Job sukses melakukan commit | Ledger menghubungkan debit dengan user, job, periode, fitur, dan amount. |
| QUOTA-04 | System failure melakukan release | Saldo kembali otomatis; alasan dan error tercatat. |
| QUOTA-05 | Retry tidak menagih ulang | Idempotency key job mempertahankan reserve/commit yang sama. |
| QUOTA-06 | Saldo tidak boleh negatif | Job ditolak dengan `INSUFFICIENT_QUOTA` dan CTA upgrade/top-up. |
| QUOTA-07 | Credit mahal terpisah dari menit | AI Shorts, dubbing, actor, lip-sync, dan media generatif memakai wallet credit. |
| QUOTA-08 | User melihat ledger ringkas | Usage page menampilkan tanggal, project, fitur, debit/release, dan saldo. |

Formula MVP:

```text
source_minutes = ceil(source_duration_seconds / 60)
available = granted + purchased + adjustments - committed - reserved
```

### 9.4 Project, job, dan file

| ID | Requirement | Acceptance criteria |
| --- | --- | --- |
| JOB-01 | Setiap project dan job memiliki owner | Query, status, edit, render, publish, dan download selalu memeriksa owner/admin. |
| JOB-02 | Submit memakai state machine | Status minimum: validating, queued, processing, completed, failed, cancelled. |
| JOB-03 | Progress dapat dipulihkan setelah refresh | User kembali ke job yang sama tanpa mengulang proses. |
| JOB-04 | Error dapat ditindaklanjuti | User melihat pesan aman dan aksi retry; admin melihat stage dan correlation ID. |
| JOB-05 | File user default private | Tidak ada static public URL untuk upload/output privat. |
| JOB-06 | Download memakai kontrol akses | API memeriksa owner lalu memberi stream atau signed URL singkat. |
| JOB-07 | Retention mengikuti paket | Tanggal penghapusan terlihat; cleanup mencatat hasil dan kegagalan. |
| JOB-08 | Gallery publik membutuhkan opt-in | Default false; user dapat mencabut publikasi tanpa menghapus project privat. |

### 9.5 Integrasi fitur ShortsCraft

| ID | Requirement | Acceptance criteria |
| --- | --- | --- |
| CORE-01 | Clip Generator memakai endpoint core yang ada | Input dan hasil existing tetap bekerja melalui SaaS guard. |
| CORE-02 | Editor hanya membuka project milik user | Transcript, EDL, scene, reframe, rerender, subtitle, hook, effect, dan translate dilindungi. |
| CORE-03 | YouTube Studio mengikuti plan | User tanpa entitlement mendapat upgrade prompt; user eligible dapat memakai alur existing. |
| CORE-04 | AI Shorts membutuhkan subscriber dan credit | Estimasi credit ditampilkan sebelum generate; gagal sistem me-release credit. |
| CORE-05 | Social profile terisolasi per user | Satu user tidak dapat melihat atau memakai koneksi sosial user lain. |
| CORE-06 | Publish membutuhkan konfirmasi tujuan | Platform, akun, caption, mode, dan waktu tayang diperlihatkan sebelum submit. |
| CORE-07 | BYOK menjadi pilihan kebijakan | Jika diaktifkan, key terenkripsi dan tidak muncul kembali dalam bentuk penuh. |

### 9.6 Billing center dan account page

| ID | Requirement | Acceptance criteria |
| --- | --- | --- |
| SELF-01 | User melihat paket dan status | Nama plan, status, renewal/end date, usage, dan credit terlihat. |
| SELF-02 | User dapat mengelola subscription | Upgrade, downgrade, cancel, dan recovery menggunakan flow yang sah. |
| SELF-03 | User melihat riwayat invoice | Filter sederhana dan tautan receipt tersedia bila gateway menyediakan. |
| SELF-04 | User melihat kebijakan retention | Project yang mendekati penghapusan diberi tanggal dan peringatan. |
| SELF-05 | User dapat logout dari perangkat aktif | MVP wajib logout session sekarang; logout semua perangkat dapat P1. |

### 9.7 Admin dan support

| ID | Requirement | Acceptance criteria |
| --- | --- | --- |
| ADMIN-01 | Admin dapat mencari user | Cari lewat email, user ID, subscription ID, invoice ID, atau job ID. |
| ADMIN-02 | Admin melihat customer timeline | Login, checkout, webhook, invoice, ledger, job, dan notification tersusun kronologis. |
| ADMIN-03 | Admin dapat adjustment quota | Amount dan reason wajib; ledger append-only; actor admin tercatat. |
| ADMIN-04 | Admin dapat suspend user | Job baru dan publish diblokir; alasan dan waktu tercatat. |
| ADMIN-05 | Admin dapat retry operasi aman | Retry webhook processing/job cleanup bersifat idempotent. |
| ADMIN-06 | Data sensitif disamarkan | Secret, token, detail pembayaran, dan credential sosial tidak tampil penuh. |

## 10. Layar dan Navigasi

| Layar | Peran | Isi minimum | CTA utama |
| --- | --- | --- | --- |
| Landing | Visitor | Value proposition, demo, use case, fitur, pricing, FAQ | Mulai berlangganan |
| Login | Visitor | Google, email magic link, legal notice | Lanjutkan |
| Verify | Verification pending | Status pengiriman, resend dengan cooldown, ganti email | Buka email |
| Onboarding | Signed in | Tujuan, bahasa, sumber video utama | Lihat paket |
| Pricing | All users | Paket IDR, kuota, batas, renewal, FAQ | Pilih paket |
| Payment return | Checkout pending | Verifikasi, polling status, bantuan | Masuk dashboard setelah aktif |
| Dashboard | Subscriber | Saldo, recent projects, workflow cards, status queue | Buat project |
| Clip Generator | Eligible subscriber | Input, format, layout, target clip, estimasi | Proses video |
| AI Shorts | Subscriber + credit | Product input, script, actor, voice, cost mode, estimasi | Generate |
| YouTube Studio | Creator/Pro | Thumbnail, title, description/chapter, publish | Buat aset |
| Project result | Owner | Preview, edit, reframe, subtitle, download, publish | Download/publish |
| History | Signed in | Project, status, usage, expiry, reopen | Buka project |
| Billing | Signed in | Plan, usage, credit, invoice, renewal, cancel | Kelola paket |
| Settings | Signed in | Profil, preferensi, social connections, BYOK bila aktif | Simpan |
| Admin | Admin | User, billing, ledger, job, event, audit | Tangani kasus |

Navigasi subscriber MVP:

1. Dashboard.
2. Clip Generator.
3. AI Shorts.
4. YouTube Studio.
5. History, Billing, dan Settings melalui menu akun.

## 11. State Model

### 11.1 Subscription state

| Status internal | Pemicu | Job baru | Data/project lama | Tindakan user |
| --- | --- | --- | --- | --- |
| none | Belum checkout | Tidak | Akun saja | Pilih paket |
| pending | Checkout dibuat | Tidak | Akun saja | Selesaikan/ulang checkout |
| active | Webhook activation/payment sukses | Ya | Penuh sesuai paket | Gunakan produk |
| retrying | Renewal gagal dan gateway retry | Sesuai grace policy | Ya | Perbaiki pembayaran |
| past_due | Retry habis, masih dalam grace | Tidak | Lihat/download sesuai retention | Bayar kembali |
| cancel_at_period_end | User cancel | Ya sampai akhir periode | Ya | Resume bila tersedia |
| expired | Periode/grace selesai | Tidak | Billing + data sampai retention habis | Subscribe kembali |
| suspended | Keputusan admin/risk | Tidak | Sesuai keputusan admin | Hubungi support |

### 11.2 Job state

| Status | Arti | Ledger |
| --- | --- | --- |
| validating | Input diperiksa | Belum reserve |
| queued | Lolos validasi dan masuk antrean | Reserved |
| processing | Worker sedang berjalan | Reserved |
| completed | Output minimum berhasil dibuat | Committed |
| failed_system | Gagal karena sistem/provider | Released |
| failed_user_input | Input rusak/tidak didukung | Released; abuse dapat ditinjau |
| cancelled | Dibatalkan sesuai batas tahap | Release atau partial commit sesuai operasi yang sudah dibayar |

## 12. Data dan Ownership

| Entity | Field bisnis minimum | Invariant |
| --- | --- | --- |
| users | id, email, name, status, locale, created_at | Email ternormalisasi dan unik sesuai aturan linking |
| identities | user_id, provider, provider_subject | Kombinasi provider-subject unik |
| sessions | user_id, token_hash, expires_at, revoked_at | Token mentah tidak disimpan |
| legal_consents | user_id, document, version, accepted_at | Append-only |
| plans | code, version, price_idr, quota, limits, active | Checkout menyimpan versi plan |
| subscriptions | user_id, gateway refs, plan_version, status, period dates | Maksimal satu subscription efektif per user |
| checkout_intents | user_id, plan, amount, gateway_session, status, expires_at | Reference ID unik |
| payment_events | gateway_event_id, type, payload_ref, received_at, processed_at | Event ID unik dan idempotent |
| invoices | user_id, subscription_id, amount, currency, status, paid_at | Tidak aktif hanya dari browser redirect |
| wallets | user_id, unit, granted, purchased | Saldo diturunkan dari ledger atau direkonsiliasi |
| usage_ledger | user_id, job_id, unit, amount, state, reason | Append-only; reserve/commit/release seimbang |
| projects | owner_user_id, workflow, status, expiry_at | Owner wajib |
| jobs | project_id, owner_user_id, idempotency_key, state, cost | Owner dan idempotency key wajib |
| assets | owner_user_id, project_id, object_key, visibility, expiry_at | Default private |
| social_connections | user_id, provider, credential_ref, status | Credential terenkripsi |
| audit_logs | actor, action, target, reason, timestamp | Tidak dapat diedit melalui aplikasi |

## 13. Interface Contract Tingkat Produk

Endpoint baru memakai namespace `/api/saas` agar tidak bertabrakan dengan endpoint core ShortsCraft.

| Area | Interface minimum | Output penting |
| --- | --- | --- |
| Session | `GET /api/saas/me`, `POST /api/saas/auth/*`, `POST /api/saas/logout` | User, status, subscription summary |
| Plans | `GET /api/saas/plans` | Catalog aktif dan price version |
| Checkout | `POST /api/saas/checkout/session` | Checkout ID dan hosted URL |
| Webhook | `POST /api/saas/webhooks/xendit` | Acknowledgement setelah validasi/persist |
| Subscription | `GET /api/saas/subscription`, cancel/change/recover actions | Status, entitlement, period |
| Usage | `GET /api/saas/usage`, `POST /api/saas/jobs/estimate` | Balance, ledger, estimate |
| Jobs | `POST /api/saas/jobs`, status, cancel, history | Owned job dan progress |
| Assets | Protected download/publish actions | Stream atau signed URL singkat |
| Admin | `/api/saas/admin/*` | Support views dan audited actions |

Semua response error bisnis memiliki `code`, `message` aman, `correlation_id`, dan optional `action`. Kode minimum mencakup `AUTH_REQUIRED`, `PLAN_REQUIRED`, `PAYMENT_PENDING`, `PAYMENT_PAST_DUE`, `INSUFFICIENT_QUOTA`, `FEATURE_NOT_INCLUDED`, `ASSET_EXPIRED`, dan `JOB_FAILED`.

## 14. Security, Privacy, dan Abuse

| Area | Requirement |
| --- | --- |
| Authentication | Hash token, expiry, rotation/revocation, rate limit login, anti-enumeration email |
| Authorization | Owner check pada setiap project/job/asset; admin role terpisah |
| Payment | Secret server-side, webhook verification, replay protection, event allowlist |
| Upload | MIME/signature validation, size/duration limit, filename sanitization, malware strategy |
| Storage | Private bucket, encryption at rest, scoped key, signed URL singkat, cleanup |
| Secrets | Environment/secret manager; tidak masuk repository, log, browser, atau analytics |
| Privacy | Project default private; gallery dan penggunaan contoh harus opt-in |
| Content | User menyatakan memiliki hak input; abuse reporting dan suspension tersedia |
| Audit | Perubahan billing, quota, suspension, dan visibility tercatat |

Dokumen legal sebelum launch: Terms of Service, Privacy Policy, Refund Policy, Content Policy, dan Copyright/User Content Responsibility.

## 15. Reliability dan Observability

| Area | Requirement | Signal |
| --- | --- | --- |
| Checkout | Intent dan gateway reference dapat direkonsiliasi | Checkout pending terlalu lama |
| Webhook | Persist-before-process, retry aman, dead-letter/manual replay | Error rate, latency, duplicate count |
| Queue | Batas concurrency per plan dan global | Queue depth, wait time, worker health |
| Processing | Stage dan correlation ID pada setiap job | Success rate, duration, provider error |
| Metering | Reserve/commit/release dapat direkonsiliasi harian | Orphan reserve, negative balance |
| Storage | Upload/output dan cleanup terpantau | Storage growth, failed delete, egress |
| Cost | Provider cost diatribusikan ke job/user/feature | Cost per source minute dan gross margin |
| Notification | Pengiriman dan bounce tercatat | Delivery success dan retry |

SLO pilot yang disarankan:

1. Webhook valid diproses dalam 60 detik pada kondisi normal.
2. Status job pulih setelah refresh tanpa membuat job ganda.
3. Tidak ada akses lintas user pada pengujian authorization.
4. Tidak ada double debit pada retry atau webhook duplikat.
5. Backup database harian dan prosedur restore diuji sebelum pelanggan publik.

## 16. Event Analytics

| Event | Properties minimum | Tujuan |
| --- | --- | --- |
| landing_viewed | source, campaign, use_case | Akuisisi |
| signup_started/completed | method, attribution | Funnel akun |
| plan_selected | plan_code, price_version | Minat paket |
| checkout_created/returned | plan, checkout_id | Friction checkout |
| subscription_activated | plan, gateway, cycle | Revenue activation |
| job_estimated/submitted | workflow, units, plan | Penggunaan |
| job_completed/failed | workflow, duration, error_class, cost | Reliability dan margin |
| first_value_reached | workflow, elapsed_from_payment | North Star |
| quota_low/exhausted | unit, balance, plan | Upgrade/top-up |
| subscription_cancelled | plan, reason, tenure | Churn |

Analytics tidak boleh menerima video, transcript, prompt privat, payment payload penuh, token, atau API key.

## 17. Notification Matrix

| Peristiwa | In-app | Email | Waktu |
| --- | --- | --- | --- |
| Magic link | Status kirim | Link login | Segera |
| Payment active | Banner sukses | Receipt/aktivasi | Setelah webhook |
| Payment retrying | Banner persisten | Instruksi recovery | Setiap perubahan penting, tanpa spam |
| Payment failed/expired | Paywall dengan CTA | Status dan langkah perbaikan | Setelah status final |
| Quota 80%/100% | Meter dan CTA | Opsional pada 80%, wajib pada habis | Sekali per threshold/periode |
| Job completed | Toast/status | Opsional sesuai preferensi | Setelah output tersedia |
| Job failed | Error dan retry | Jika job berjalan di background | Setelah state final |
| Retention expiry | Tanggal pada project | Peringatan | Beberapa hari sebelum hapus |

## 18. Error dan Recovery Scenarios

| Skenario | Perilaku yang diwajibkan |
| --- | --- |
| User kembali dari checkout sebelum webhook | Tampilkan verifikasi; poll status; jangan aktifkan dari query string. |
| Webhook sama dikirim berulang | Kembalikan sukses untuk event yang sudah diproses; jangan ulang side effect. |
| Aktivasi webhook terlambat | Checkout intent tetap dapat dicocokkan; user dapat refresh tanpa bayar lagi. |
| Pembayaran sukses tetapi grant quota gagal | Event masuk retry/reconciliation; subscription tidak hilang; alert admin. |
| Job gagal setelah reserve | Release otomatis bila tidak ada biaya irreversible; ledger menyimpan alasan. |
| Browser ditutup saat processing | Job terus berjalan; history menampilkan progress saat user kembali. |
| File output hilang/expired | Metadata menjelaskan expiry; tombol download nonaktif; opsi regenerate jika input tersedia. |
| Provider sosial gagal publish | Hasil video tetap aman; status publish gagal dapat di-retry tanpa render ulang. |
| User membuka object milik user lain | 404/403 aman tanpa membocorkan metadata; security event dicatat. |
| Gateway outage | Checkout dinonaktifkan sementara dengan pesan; pelanggan aktif tetap dapat memakai haknya. |

## 19. Non-Goals MVP

| Non-goal | Alasan |
| --- | --- |
| White-label/reseller | Menambah risiko lisensi dan kompleksitas support. |
| Unlimited plan | Biaya variabel belum cukup terukur. |
| Team seat/client approval | Ditunda sampai kebutuhan agensi terbukti. |
| Custom payment form | Hosted checkout mengurangi scope dan risiko data pembayaran. |
| Native mobile app | Web responsif cukup untuk validasi pasar awal. |
| Marketplace template | Tidak diperlukan untuk membuktikan willingness to pay. |
| Public API/MCP per subscriber | Ditunda sampai auth, quota, dan abuse control matang. |
| Training model dari konten user | Membutuhkan consent dan kebijakan data tambahan. |

## 20. Release Scope

### Release 0 — kesiapan bisnis dan biaya

| Deliverable | Exit criteria |
| --- | --- |
| Keputusan lisensi | SaaS layer independen pada core MIT terdokumentasi |
| Benchmark biaya | Minimal 20 job lintas durasi dan workflow tercatat |
| Plan configuration | Harga, quota, concurrency, retention disetujui |
| Xendit merchant setup | Channel recurring aktif dan webhook test tersedia |
| Legal | Terms, Privacy, Refund, Content Policy siap ditampilkan |

### Release 1 — paid MVP

| Deliverable | Exit criteria |
| --- | --- |
| Login dan session | Magic link + Google, consent, logout lolos acceptance test |
| Subscription | Plan, hosted checkout, verified webhook, invoice, cancel |
| Entitlement dan quota | Server guard dan reserve/commit/release lolos concurrency test |
| Clip Generator | Existing core dapat digunakan pelanggan aktif end-to-end |
| Private project | History, owner check, private download, retention aktif |

### Release 2 — value expansion

| Deliverable | Exit criteria |
| --- | --- |
| YouTube Studio | Entitlement Creator/Pro dan metering bekerja |
| AI Shorts credit | Estimate dan wallet credit terhubung ke existing pipeline |
| Social publishing | Koneksi per user, schedule, retry publish aman |
| Billing recovery | Renewal retry/past_due notifications dan recovery flow |
| Admin/analytics | Support timeline, adjustment audit, cost dashboard tersedia |

### Release 3 — scale

| Deliverable | Exit criteria |
| --- | --- |
| Agency workspace | Tenant, seat, role, folder klien, approval diuji |
| Public API/MCP | Scoped API key, quota, rate limit, revoke, audit tersedia |
| Advanced brand memory | Preset brand dan preferensi dapat dipakai ulang |
| Queue scaling | Autoscaling/worker pool memenuhi SLO yang ditetapkan |
| Growth systems | Referral/annual plan hanya setelah unit economics sehat |

## 21. End-to-End Acceptance Scenarios

| ID | Scenario | Hasil yang harus benar |
| --- | --- | --- |
| E2E-01 | User baru login Google, pilih Creator, bayar, upload video, download | Subscription aktif via webhook; quota terdebit sekali; asset hanya dapat diunduh owner. |
| E2E-02 | User login magic link, checkout ditutup sebelum bayar | Status tetap pending/no plan; tidak dapat membuat job; dapat membuat checkout pengganti setelah intent expired. |
| E2E-03 | Gateway mengirim webhook activation dua kali | Satu subscription, satu invoice, satu grant quota. |
| E2E-04 | Dua job dikirim bersamaan dengan saldo hanya cukup untuk satu | Satu reserve sukses; satu ditolak `INSUFFICIENT_QUOTA`; saldo tidak negatif. |
| E2E-05 | Worker gagal saat processing | Job failed, reserve dilepas sesuai policy, user mendapat retry, admin mendapat correlation ID. |
| E2E-06 | Renewal masuk retrying lalu sukses | Grace banner muncul lalu hilang; akses dan periode baru benar; tidak ada grant ganda. |
| E2E-07 | User cancel di tengah periode | Job tetap bisa dibuat sampai period end; sesudah itu diblokir; project lama mengikuti retention. |
| E2E-08 | User A menebak job/file User B | Tidak mendapat data atau file; attempt tercatat untuk security monitoring. |
| E2E-09 | User memakai AI Shorts tanpa credit | Estimasi tampil; generate diblokir; CTA top-up; menit utama tidak terpotong. |
| E2E-10 | Social publish gagal setelah video selesai | Video tetap bisa diunduh; publish dapat di-retry tanpa render dan debit render baru. |

## 22. Keputusan Produk yang Sudah Tetap

| Keputusan | Nilai |
| --- | --- |
| Pasar | Indonesia |
| Mata uang | IDR |
| Monetisasi | Subscription bulanan + quota + add-on credit |
| Gateway | Xendit-first; Midtrans hanya opsi cadangan |
| Checkout | Hosted checkout dan payment channel yang gateway aktifkan |
| Aktivasi | Webhook valid adalah sumber kebenaran |
| Scope engine | Gunakan kemampuan ShortsCraft core yang sudah ada |
| Scope SaaS | Bangun auth, billing, entitlement, quota, tenancy, private storage, admin |
| Lisensi | Jangan gunakan backend `cloud/` untuk SaaS publik tanpa izin tertulis |
| Privacy | Project default private; gallery publik opt-in |

## 23. Keputusan Terbuka Sebelum Release 0 Selesai

| Keputusan | Rekomendasi awal | Cara menetapkan |
| --- | --- | --- |
| Nama brand dan domain | Nama lokal yang mudah diucapkan dan tidak bergantung pada merek upstream | Cek merek/domain sebelum publikasi |
| Harga dan quota | Tiga paket; cost ratio maksimal 50% saat pilot | Benchmark minimal 20 job dan simulasi gateway fee |
| Grace period | Singkat dan jelas, misalnya beberapa hari | Sesuaikan retry configuration gateway dan risiko biaya |
| Retention | Berbeda per paket dan terlihat sebelum bayar | Hitung storage/egress serta kebutuhan user pilot |
| Refund policy | Refund kasus duplicate/broken service; credit untuk kegagalan terbatas | Review legal dan biaya provider irreversible |
| BYOK | Nonaktif untuk core managed; opsional untuk fitur mahal | Uji apakah add-on credit memberi margin lebih baik |
| Free trial | Tidak ada compute gratis pada paid MVP; demo publik cukup | Uji conversion pilot sebelum memberi kuota gratis |
| Pajak/invoice formal | Ikuti status badan usaha dan kewajiban yang berlaku | Validasi dengan akuntan/konsultan Indonesia |

## 24. Handoff Implementasi

PRD membagi implementasi menjadi lima capability yang dapat direncanakan dan diuji terpisah:

1. Identity, session, consent, dan tenant ownership.
2. Plan catalog, Xendit checkout, webhook, subscription, dan invoice.
3. Entitlement, quota ledger, job gateway, dan private asset access.
4. Integrasi workflow existing: Clip Generator dahulu, lalu YouTube Studio dan AI Shorts.
5. Billing self-service, admin/support, notification, analytics, dan reconciliation.

Urutan implementasi wajib mengikuti dependensi di atas. Capability 1–3 harus selesai sebelum ShortsCraft core dibuka kepada pelanggan berbayar.

Referensi gateway yang diverifikasi saat PRD dibuat:

- Xendit Subscriptions Overview: https://docs.xendit.co/docs/subscriptions-overview
- Xendit Payment Sessions Overview: https://docs.xendit.co/v1/docs/payment-sessions-overview
- Xendit How Subscriptions Work: https://docs.xendit.co/docs/how-subscriptions-work

