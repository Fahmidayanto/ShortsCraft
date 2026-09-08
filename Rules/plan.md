# ShortsCraft SaaS Indonesia - Business Plan End-to-End

Tanggal: 2026-09-06
Status: rencana bisnis dan produk, belum rencana implementasi kode
Pasar awal: Indonesia
Model monetisasi: subscription otomatis IDR + quota + add-on credits

## 1. Tujuan

ShortsCraft dijadikan platform berlangganan untuk membuat konten video pendek dari video panjang, produk, atau kebutuhan YouTube. User harus daftar, memilih paket, membayar lewat gateway otomatis, lalu mendapat akses sesuai kuota.

Tujuan bisnis:

1. Menjual akses ShortsCraft sebagai layanan online.
2. Menghasilkan pendapatan berulang bulanan.
3. Membatasi biaya AI, render, storage, dan bandwidth dengan sistem kuota.
4. Melayani banyak tipe user tanpa membuat aplikasi terpisah.
5. Menyiapkan fondasi untuk agensi, team, dan API di fase berikutnya.

## 2. Posisi Produk

Positioning utama:

> "Platform video AI untuk membuat shorts, promo, dan aset YouTube lebih cepat, dengan sistem kuota yang jelas untuk kreator, editor, UMKM, dan agensi Indonesia."

Bukan sekadar tool potong video. Produk harus terasa seperti studio produksi konten ringan:

1. Upload video panjang, jadi beberapa short siap edit.
2. Buat video promosi dari produk atau script.
3. Bantu judul, thumbnail, deskripsi, dan chapter YouTube.
4. Simpan riwayat output, pemakaian, invoice, dan project.
5. Beri paket berbeda untuk volume kerja berbeda.

## 3. Target User

Target luas boleh, tetapi landing page dan paket harus tetap jelas. Segmentasi dilakukan lewat use case, bukan aplikasi terpisah.

| Segmen | Kebutuhan | Fitur utama | Alasan bayar |
| --- | --- | --- | --- |
| Kreator konten | Potong video panjang jadi shorts | Clip generator, subtitle, editor | Hemat waktu produksi |
| Podcaster | Ambil momen menarik dari episode panjang | Auto highlight, transcript, caption | Lebih banyak konten dari 1 rekaman |
| Editor freelance | Kerjakan banyak video klien | Project history, quota besar, download cepat | Produktivitas dan margin jasa |
| Agensi | Banyak brand dan output rutin | Multi project, concurrency, seat/team | Operasi konten skala kecil-menengah |
| UMKM | Buat video promosi produk | UGC AI, script, voice, B-roll | Iklan dan konten jualan |
| Tim marketing | Campaign video pendek | Template workflow, YouTube Studio, scheduler | Konsistensi produksi |

## 4. Penawaran Utama

Produk MVP sebaiknya tidak menjual semua fitur sekaligus sebagai "unlimited AI". Penawaran awal dibuat dalam 4 value bucket.

| Value bucket | Isi | Status bisnis |
| --- | --- | --- |
| Long-to-short | Upload/URL video, auto clips, reframe, subtitle, edit, download | Core MVP |
| YouTube Studio | Title ideas, thumbnail helper, description, chapter | Core MVP ringan |
| UGC AI | Product URL/description, actor, voice, B-roll, promo script | Add-on credit |
| Agency workflow | Multi project, client folders, team seats, concurrency | Fase setelah MVP |

Urutan prioritas:

1. Long-to-short + subtitle + download.
2. Payment + account + quota.
3. YouTube title/thumbnail helper.
4. UGC AI sebagai add-on.
5. Team/agency setelah ada pengguna bayar.

## 5. Prinsip Monetisasi

ShortsCraft tidak boleh dijual sebagai akses tanpa batas karena biaya render, AI, storage, dan egress bisa naik cepat. Model yang disarankan:

1. Subscription bulanan untuk akses dan kuota utama.
2. Kuota utama dihitung dari menit video sumber.
3. Credit terpisah untuk fitur mahal seperti UGC AI, TTS, dubbing, actor, dan lip-sync.
4. Top up untuk user yang habis kuota sebelum renewal.
5. Upgrade paket untuk user yang rutin melewati batas.

Aturan penting:

- Harga harus dalam IDR.
- Quota harus terlihat sebelum user memproses job.
- Job harus menampilkan estimasi pemakaian.
- Kuota dipotong saat job benar-benar berhasil, atau memakai sistem reserve-release.
- User expired tetap bisa login ke billing, invoice, dan upgrade, tetapi tidak bisa membuat job baru.

## 6. Paket Awal

Angka di bawah adalah struktur paket. Harga final harus ditentukan setelah mengukur biaya aktual per menit render dan biaya API.

| Paket | Target | Kuota bulanan | Fitur | Batas |
| --- | --- | --- | --- | --- |
| Starter | Kreator kecil, UMKM | Rendah | Long-to-short, subtitle, download | 1 job aktif, retention pendek |
| Creator | Kreator rutin, podcaster | Sedang | Semua Starter + lebih banyak clip/output | 2 job aktif, retention lebih panjang |
| Pro | Editor freelance | Tinggi | Semua Creator + priority queue | 3 job aktif, history lebih panjang |
| Agency | Agensi kecil | Sangat tinggi | Multi project, team seat, client folders | Banyak seat, concurrency lebih besar |
| Add-on Credit | Semua | Credit tambahan | UGC AI, TTS, dubbing, actor | Dipakai per generasi |

Paket awal yang disarankan untuk launch:

1. Starter.
2. Creator.
3. Pro.
4. Add-on Credit.

Agency bisa ditawarkan sebagai "contact sales" sampai multi-seat dan client workspace matang.

## 7. Payment Gateway Indonesia

Keputusan user: langsung gateway otomatis.

Rekomendasi awal: Xendit-first, Midtrans sebagai opsi kedua.

Alasan Xendit-first:

1. Ada produk Subscriptions untuk recurring payment.
2. Ada hosted checkout/payment flow.
3. Ada webhook untuk aktivasi dan siklus pembayaran.
4. Ada konsep retry untuk pembayaran gagal.
5. Cocok untuk subscription bulanan IDR.

Catatan Midtrans:

1. Subscription API tersedia.
2. Dokumentasi menyebut dukungan recurring untuk credit card dan GoPay tokenization.
3. Perlu validasi apakah metode bayar itu cukup untuk target user Indonesia.

Sumber referensi:

- Xendit Subscriptions Overview: https://docs.xendit.co/docs/subscriptions-overview
- Midtrans Create Subscription: https://docs.midtrans.com/reference/create-subscription
- Midtrans HTTP Notification: https://docs.midtrans.com/reference/http-notification

## 8. Alur Payment End-to-End

Alur checkout:

1. User daftar akun.
2. User memilih paket.
3. Backend membuat payment session/subscription di gateway.
4. User diarahkan ke hosted checkout.
5. Gateway mengirim webhook ke backend.
6. Backend memverifikasi signature/webhook.
7. Backend mengaktifkan subscription dan menambah quota.
8. User masuk dashboard dan bisa membuat job.

Status payment minimum:

| Status internal | Arti | Akses |
| --- | --- | --- |
| pending | Checkout dibuat, belum dibayar | Billing only |
| active | Pembayaran sukses dan subscription aktif | Full sesuai paket |
| retrying | Renewal gagal, gateway mencoba ulang | Bisa dibuat grace period |
| past_due | Gagal bayar melewati grace period | Tidak bisa buat job baru |
| cancelled | User cancel renewal | Aktif sampai akhir periode |
| expired | Periode habis tanpa renewal | Billing only |
| refunded | Pembayaran dibatalkan/dikembalikan | Sesuai kebijakan refund |

Aturan wajib:

- Jangan aktifkan akun dari redirect success di browser.
- Aktivasi hanya dari webhook valid.
- Webhook harus idempotent agar event duplikat tidak menggandakan quota.
- Semua payment event disimpan untuk audit.
- Invoice dan status payment harus bisa dilihat user.

## 9. Customer Journey

Journey user dari awal sampai renewal:

1. Discover
   - User melihat landing page.
   - User melihat contoh before-after.
   - User membandingkan harga IDR dan quota.
   - User membaca use case sesuai dirinya.

2. Subscribe
   - User daftar akun.
   - User pilih paket.
   - User checkout.
   - Webhook sukses mengaktifkan akses.

3. Produce
   - User masuk dashboard.
   - User upload video atau masukkan URL.
   - Sistem estimasi penggunaan quota.
   - User menjalankan job.
   - User preview, edit, subtitle, dan download.

4. Expand
   - User memakai lebih banyak quota.
   - User membeli top-up.
   - User upgrade paket.
   - User mulai memakai UGC AI atau YouTube Studio.

5. Retain
   - User melihat invoice dan pemakaian.
   - Renewal otomatis berjalan.
   - Jika gagal, gateway retry.
   - Jika cancel, akses aktif sampai periode berakhir.

## 10. Mindmap

Mindmap visual sudah dibuat di:

- JPG: `shortscraft/docs/shortscraft-saas-indonesia-mindmap.jpg`
- Mermaid: `shortscraft/docs/shortscraft-saas-indonesia-mindmap.mmd`

Ringkasan alur:

```mermaid
flowchart TD
  A[Pengunjung Indonesia] --> B[Landing page]
  B --> C[Daftar akun]
  C --> D[Pilih paket]
  D --> E[Checkout IDR]
  E --> F{Webhook sukses?}
  F -->|Ya| G[Akun aktif + kuota]
  F -->|Tidak| H[Billing only]
  G --> I[Pilih workflow]
  I --> J[Potong video]
  I --> K[UGC AI]
  I --> L[YouTube Studio]
  I --> M[Multi project]
  J --> N[Estimasi quota]
  K --> N
  L --> N
  M --> N
  N --> O{Quota cukup?}
  O -->|Ya| P[Proses job]
  O -->|Tidak| Q[Top up / upgrade]
  P --> R[Preview / edit / download]
  R --> S[History / invoice / usage]
  S --> T[Renew / cancel / upgrade]
```

## 11. Fitur SaaS yang Dibutuhkan

Fitur bisnis minimal:

| Area | Kebutuhan | Alasan |
| --- | --- | --- |
| Account | Register, login, verify email, reset password | Identitas user |
| Subscription | Paket, status, periode, renewal | Hak akses |
| Payment | Checkout, webhook, invoice, refund marker | Uang dan audit |
| Entitlement | Cek akses tiap route/job/download | Paywall nyata |
| Usage | Reserve, commit, release quota | Kontrol biaya |
| Admin | User, subscription, event, usage, support | Operasi harian |
| Notification | Email payment success, failed, quota low | Retensi |
| Storage | Private media per user | Proteksi data |

Fitur yang boleh ditunda:

1. Team seat.
2. Client workspace.
3. API key publik.
4. Affiliate/referral.
5. White-label.

## 12. Data Bisnis Minimum

Entity minimum:

| Entity | Isi utama |
| --- | --- |
| users | email, name, password/oauth, status, created_at |
| plans | code, name, price_idr, quota_minutes, credits, limits |
| subscriptions | user_id, plan_id, gateway, gateway_subscription_id, status, current_period |
| payment_events | gateway_event_id, type, payload, processed_at |
| invoices | user_id, amount_idr, status, gateway_invoice_id, paid_at |
| usage_ledger | user_id, job_id, type, amount, status, created_at |
| jobs | owner_user_id, workflow, input, status, cost_estimate, output |
| credit_wallets | user_id, balance, type |

Aturan data:

- `gateway_event_id` harus unique.
- `job.owner_user_id` wajib ada.
- Download hanya boleh oleh owner atau admin.
- Usage ledger append-only untuk audit.
- Admin adjustment harus tercatat dengan reason.

## 13. Quota dan Metering

Quota utama:

1. Source minutes untuk video panjang.
2. Output count untuk jumlah clip/render.
3. Storage days untuk retention file.
4. Concurrent jobs untuk beban server.
5. AI credits untuk fitur mahal.

Formula sederhana MVP:

```text
quota_used_minutes = ceil(source_video_duration_seconds / 60)
```

Untuk fitur mahal:

```text
credit_used = base_generation_credit + provider_cost_multiplier
```

Reserve-commit-release:

1. Saat user submit job, sistem reserve estimasi quota.
2. Jika job sukses, reserve menjadi committed.
3. Jika job gagal karena error sistem, reserve dilepas.
4. Jika job dibatalkan user setelah mulai, aturan refund quota harus jelas.
5. Jika retry internal terjadi, jangan charge dua kali untuk input sama.

## 14. Legal dan Lisensi

Temuan lisensi lokal:

- Root `shortscraft/LICENSE` memakai MIT untuk bagian di luar `cloud/`.
- `shortscraft/cloud/LICENSE` memakai ShortsCraft Commercial License.
- Folder `cloud/` tidak boleh ditawarkan ke pihak ketiga sebagai hosted/paid SaaS tanpa perjanjian komersial terpisah.

Implikasi bisnis:

1. Jangan menggunakan atau menjual fitur dari `cloud/` sebagai SaaS publik tanpa izin.
2. Untuk jalur cepat dan aman, bangun sistem account, billing, quota, dan entitlement sendiri di atas core MIT.
3. Alternatif: hubungi pemegang lisensi untuk perjanjian komersial, lalu gunakan fondasi `cloud/` jika disetujui.

Keputusan rencana ini:

> Pakai core ShortsCraft di luar `cloud/` dan rancang SaaS layer independen. Folder `cloud/` hanya menjadi referensi pembelajaran internal, bukan basis produk hosted publik kecuali lisensi komersial sudah diperoleh.

## 15. Infrastruktur Operasional

Komponen produksi:

| Komponen | Fungsi |
| --- | --- |
| Frontend HTTPS | Dashboard user, pricing, billing, editor |
| Backend API | Auth, jobs, payment, quota, admin |
| Renderer | Proses Remotion/render video |
| Queue worker | Menjalankan job berat |
| Database | User, subscription, quota, jobs |
| Object storage | Upload dan output private |
| Payment gateway | Checkout, recurring, webhook |
| Email provider | Verification, invoice, payment failed |
| Monitoring | Error, job duration, cost, queue |

Port lokal yang sudah dikenal:

| Service | Port |
| --- | --- |
| Backend FastAPI | 8000 |
| Frontend Vite dev | 5175 |
| Renderer | 3100 |

Produksi sebaiknya:

- Public hanya HTTPS 443.
- Backend dan renderer tidak dibuka langsung ke publik.
- File video tidak disajikan sebagai static public URL.
- Download memakai signed URL atau route yang cek owner.
- Secret gateway/API disimpan di environment manager, bukan repository.

## 16. Admin dan Operasi Harian

Admin panel minimum:

1. Cari user berdasarkan email.
2. Lihat subscription, invoice, dan payment event.
3. Lihat usage dan job history.
4. Beri manual adjustment quota dengan reason.
5. Disable user jika abuse atau chargeback.

Operasi support:

- Template jawaban payment pending.
- Template jawaban job gagal.
- Template refund/credit adjustment.
- SLA sederhana untuk pengguna berbayar.
- Halaman status sederhana jika queue/render bermasalah.

## 17. Kebijakan Produk

Kebijakan yang harus ditulis sebelum launch:

1. Terms of Service.
2. Privacy Policy.
3. Refund Policy.
4. Content Policy.
5. Copyright/User Content Responsibility.

Aturan konten minimum:

- User bertanggung jawab atas hak video yang diupload.
- Platform boleh menolak konten ilegal, eksplisit, atau melanggar hak pihak lain.
- File user private dan tidak dipakai untuk gallery publik tanpa opt-in.
- Output bisa dihapus setelah retention period.
- Refund bisa berupa uang atau credit sesuai kondisi.

## 18. Go-To-Market Indonesia

Channel awal:

| Channel | Taktik |
| --- | --- |
| TikTok/Reels | Demo before-after dari podcast/video panjang |
| YouTube | Tutorial "1 video jadi 10 shorts" |
| Komunitas kreator | Offer pilot berbayar murah |
| Agensi kecil | Pitch hemat biaya editor |
| UMKM | Demo video produk dari 1 deskripsi |

Landing page harus punya:

1. Headline jelas dalam Bahasa Indonesia.
2. Video demo before-after.
3. Tabel harga IDR dan quota.
4. FAQ quota/payment/refund.
5. CTA "Mulai berlangganan".

## 19. Metrik Bisnis

Metrik wajib:

| Metric | Tujuan |
| --- | --- |
| Visitor to signup | Ukur landing page |
| Signup to checkout | Ukur niat beli |
| Checkout success rate | Ukur friction payment |
| Paid activation | User aktif pertama kali |
| First job success | Produk memberi value |
| Cost per processed minute | Dasar pricing |
| Gross margin per plan | Profitabilitas |
| Quota exhaustion rate | Sinyal upgrade/top-up |
| Churn monthly | Retensi |
| Support tickets per user | Beban operasional |

North Star awal:

> Jumlah user berbayar yang berhasil membuat dan mendownload output pertama dalam 24 jam setelah pembayaran.

## 20. Unit Economics

Biaya yang harus dihitung:

1. Server CPU/GPU/render per menit.
2. AI API untuk transcript, title, script, TTS, dubbing, actor.
3. Storage upload dan output.
4. Bandwidth download.
5. Payment gateway fee.

Margin target:

- Minimal gross margin 50% untuk fase awal.
- Target sehat 70% setelah optimasi.
- Paket dengan UGC AI harus dihitung terpisah karena biaya provider bisa dominan.

Formula pricing awal:

```text
minimum_price = expected_variable_cost / target_cost_ratio
```

Contoh:

```text
Jika biaya variable rata-rata Rp30.000 dan target cost ratio 30%:
minimum_price = 30000 / 0.30 = Rp100.000
```

Harga final jangan dikunci sebelum ada data 20-50 job nyata.

## 21. Risiko

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| Biaya render lebih mahal dari harga | Margin negatif | Quota ketat, cost tracking per job |
| User upload file besar | Server/storage penuh | Batas size, duration, retention |
| Payment webhook duplikat | Quota dobel | Idempotency key/event unique |
| Lisensi cloud dilanggar | Risiko hukum | Jangan pakai `cloud/` untuk SaaS publik tanpa izin |
| Output gagal sering | Refund/support naik | Queue retry, error reporting, release quota |
| Download public bocor | Data user terbuka | Private storage + owner check |

## 22. Roadmap

Fase 0 - Validasi biaya dan legal:

1. Putuskan jalur lisensi: core MIT independen atau commercial agreement.
2. Ukur biaya render per menit dari beberapa video nyata.
3. Pilih gateway otomatis.
4. Tentukan paket awal dan quota.
5. Siapkan Terms, Privacy, Refund draft.

Fase 1 - MVP berbayar:

1. Account dan login.
2. Gateway checkout otomatis.
3. Webhook aktivasi subscription.
4. Quota untuk job video.
5. Private download dan history.

Fase 2 - Growth:

1. YouTube Studio masuk paket Creator/Pro.
2. Top-up credits.
3. Email payment failed/quota low.
4. Admin support panel.
5. Cost dashboard.

Fase 3 - Agency:

1. Multi project/client folders.
2. Team seats.
3. Concurrency lebih tinggi.
4. API key.
5. White-label hanya jika lisensi dan operasi siap.

## 23. Keputusan Saat Ini

Keputusan yang sudah diambil:

1. Pasar awal: Indonesia.
2. Target user: luas, berbasis use case.
3. Monetisasi: subscription dulu.
4. Payment: langsung gateway otomatis.
5. Rencana gateway: Xendit-first, Midtrans sebagai cadangan.

Keputusan berikutnya:

1. Nama brand publik.
2. Paket dan angka quota awal.
3. Gateway final.
4. Jalur lisensi.
5. Harga launch.

## 24. Checklist Launch

Bisnis:

- [ ] Nama brand dan domain.
- [ ] Akun payment gateway.
- [ ] Rekening bisnis/penerima dana.
- [ ] Paket dan harga IDR.
- [ ] Terms, Privacy, Refund.

Produk:

- [ ] Register/login.
- [ ] Pricing page.
- [ ] Checkout gateway.
- [ ] Webhook activation.
- [ ] Quota enforcement.

Operasional:

- [ ] Admin panel.
- [ ] Payment event audit.
- [ ] Usage ledger.
- [ ] Private storage.
- [ ] Monitoring job failure.

Go-to-market:

- [ ] Demo before-after.
- [ ] Landing page Bahasa Indonesia.
- [ ] 5-10 pilot user berbayar.
- [ ] Feedback form.
- [ ] Retention follow-up.

## 25. Rekomendasi Eksekusi

Langkah paling tepat setelah plan ini:

1. Finalkan gateway: Xendit atau Midtrans.
2. Ukur biaya aktual 10 job video berbeda.
3. Tentukan paket Starter/Creator/Pro berdasarkan biaya nyata.
4. Buat desain teknis SaaS layer independen.
5. Baru implementasikan account, billing, entitlement, dan quota.

Rekomendasi pribadi:

> Pakai Xendit untuk MVP Indonesia, jual 3 paket awal, dan aktifkan akses hanya dari webhook. Jangan bangun agency/team dulu. Pastikan setiap job punya owner, quota estimate, usage ledger, dan private download sebelum launch publik.
