# ArvaFrontier — Versi Proyek Lokal (HTML/CSS/JS + FastAPI + PostgreSQL)

Paket proyek mandiri untuk menjalankan **ArvaFrontier** secara lokal menggunakan:
- **Frontend**: HTML5, CSS3, dan Vanilla JavaScript (ES Modules)
- **Backend**: Python **FastAPI** + **psycopg** (v3)
- **Database**: **PostgreSQL**

## Fitur Utama & Peningkatan

- **Keamanan & Isolasi Akun**:
  - Autentikasi server dengan verifikasi kata sandi terhash (`scrypt` + salt) serta token sesi Bearer di memori peramban (bukan `localStorage`).
  - Pemisahan sesi ketat per peran (**Petani**, **Buyer B2B**, **Admin**), tanpa tombol tukar peran di bilah navigasi.
  - Kredensial Admin tidak tertanam di kode frontend; Admin dapat dikonfigurasi via `.env` atau diklaim sekali pada awal penggunaan lewat menu **Masuk Admin**.
  - **Audit Log Permanen Admin** (`admin_audit_logs`) mencatat seluruh aksi blokir/unban kebun, reset komplain, putusan sengketa, takedown produk, verifikasi mitra, dan perubahan plafon Tempo 14 Hari.
  - Validasi unggahan foto berdasarkan *magic bytes* gambar (`JPG`, `PNG`, `WEBP`, maks 3 MB).
- **Struktur Database Ramping & Normalisasi (12 Tabel Inti)**:
  - Seluruh 12 tabel (`companies`, `users`, `buyer_addresses`, `listings`, `favorite_farmers`, `orders`, `order_items`, `order_reviews`, `order_complaints`, `stock_movements`, `transactions`, `admin_audit_logs`) memakai ID terstandar `CHAR(10)` (`PREFIX-000000`), `CHECK` integritas bisnis, `GENERATED ALWAYS AS (...) STORED` (`stock_available`), `ON UPDATE CASCADE`, indeks parsial, dan trigger `set_updated_at()`.
  - Data sementara/harian & kolom turunan (keranjang belanja, checklist cuaca, catatan kebun, notifikasi dinamis, blok lahan, rating/ulasan/komplain agregat, Auto-Grade, berat pesanan) dijalankan langsung di web/backend, dan komunikasi langsung petani ↔ pembeli menggunakan tautan WhatsApp.
  - Pencegahan overselling stok atomik dengan kunci baris database.
  - Perhitungan plafon & tagihan berjalan **Tempo 14 Hari** serta pemblokiran otomatis jika ada tagihan jatuh tempo.
  - Unggah **Bukti Transfer** (Pembeli) dan **Bukti Serah Terima + Nama Penerima** (Petani).
  - Penahanan tayang katalog otomatis untuk kebun baru hingga diverifikasi Admin.
  - Ongkos kirim berbasis jarak & estimasi berat (`kg`, `ikat`, `peti`, `karung`) serta opsi pengembalian/penggantian stok saat resolusi komplain.
  - Filter katalog Buyer (kategori, grade, rentang harga, urutkan), riwayat harga, perbandingan pemasok kategori sama, dan transparansi status verifikasi/Tempo.
- **Sistem & Sinkronisasi**:
  - Penyimpanan terpusat PostgreSQL dengan sinkronisasi lintas perangkat berkala tiap 12 detik.
  - Notifikasi keluar opsional ke **WhatsApp/Webhook** dan **SMTP Email** saat pesanan baru, komplain, verifikasi, atau moderasi Admin.

## Struktur Paket Proyek

- `sql/01_schema.sql` — Skema PostgreSQL ramping 12 tabel dengan ID berawalan `CHAR(10)`, `stock_available` otomatis, `CHECK` constraint, indeks, dan trigger `updated_at`.
- `sql/02_seed.sql` — Data awal akun testing (`123456`), mitra terverifikasi & mitra pending verifikasi, katalog komoditas, pesanan aktif/selesai, ulasan, dan buku kas.
- `backend/` — Server REST API FastAPI + layanan unggah foto aman + notifikasi keluar + penyajian file statis `frontend/`.
- `frontend/` — Antarmuka web lengkap untuk peran **Petani**, **Pembeli Bisnis (Buyer)**, dan **Admin Pengawas Platform**.

## Cara Menjalankan di Komputer Lokal

### 1. Siapkan / Perbarui Database PostgreSQL
Pastikan PostgreSQL sudah terpasang dan berjalan. Untuk instalasi baru (atau reset database lama agar mengikuti skema terbaru):

```bash
# Jika mengulang dari database lama, hapus & buat ulang terlebih dahulu:
# dropdb -U postgres kebun_harmoni

createdb -U postgres kebun_harmoni
psql -U postgres -d kebun_harmoni -f sql/01_schema.sql
psql -U postgres -d kebun_harmoni -f sql/02_seed.sql
```

### 2. Konfigurasi & Jalankan Backend FastAPI

```bash
cd backend
cp .env.example .env
# Edit .env:
# - Isi PGPASSWORD sesuai password PostgreSQL lokal Anda
# - Opsional: isi SESSION_SECRET (acak panjang) untuk mempertahankan token setelah restart
# - Opsional: isi ADMIN_EMAIL dan ADMIN_PASSCODE untuk langsung membuat akun Admin
# - Opsional: isi WHATSAPP_WEBHOOK_URL / WEBHOOK_URL atau SMTP_* untuk notifikasi keluar

python -m venv .venv
# Linux / macOS:
source .venv/bin/activate
# Windows PowerShell:
# .venv\Scripts\Activate.ps1

pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 3. Buka Aplikasi Web
Buka browser ke `http://localhost:8000`.
FastAPI otomatis menyajikan halaman HTML/CSS/JS sekaligus seluruh endpoint `/api/*`.

#### Akun Bawaan / Testing (Kata Sandi Semua Akun: `123456`)
- **Petani Terverifikasi**: `petani@kebunharmoni.id` (`dewi@tanilestari.id`, `asep@lahansejahtera.id`, `hendra@saribumi.id`, `ujang@lumbungpadi.id`)
- **Petani Baru (Menunggu Verifikasi Admin)**: `dedi@kebunciwidey.id`
- **Buyer B2B**: `buyer@dapurpagi.id` (`buyer@supermarketsegar.id`, `buyer@hotelasri.id`)
- **Admin Pengawas Platform**: `admin@kebunharmoni.id` (masuk lewat tab **Masuk Admin**)

## Deployment Vercel

Project ini menyediakan konfigurasi serverless untuk Vercel melalui `api/index.py` dan `vercel.json`.
Untuk mengaktifkan login dan data online, tambahkan environment variable berikut pada project Vercel:

- `DATABASE_URL`: URL PostgreSQL eksternal
- `SESSION_SECRET`: string acak panjang
- `ADMIN_EMAIL`: email Admin awal, jika diperlukan
- `ADMIN_PASSCODE`: passcode Admin awal, jika diperlukan

Variabel rahasia tidak boleh ditulis ke berkas README atau `.env` yang diunggah ke GitHub/Vercel.

