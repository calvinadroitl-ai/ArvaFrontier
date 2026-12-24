-- ============================================================================
-- KEBUN HARMONI - SEED DATA AWAL POSTGRESQL (SKEMA RAMPING 12 TABEL)
-- Kata sandi semua akun testing/demo: 123456
-- ============================================================================

BEGIN;

-- 1. KEBUN PETANI & USAHA PEMBELI
INSERT INTO companies (
	company_id, company_name, company_type, business_category, owner_name,
	company_phone, company_address, city, distance_km, main_commodities,
	receiving_hours, on_time_rate, verification_status, verification_note, verification_data, tempo_limit
) VALUES
	('CMP-000001', 'Kebun Harmoni', 'petani', 'Pertanian Organik', 'Budi Santoso', '0812-3456-7890', 'Pangalengan, Bandung', 'Bandung', 18, 'Tomat Ceri, Kentang Granola, Bayam Organik', '05:00 - 17:00 WIB', 98, 'verified', 'Dokumen lahan Pangalengan & standar sortir B2B terverifikasi.', '{"nik":"3204281506850001","farmCategory":"Pertanian Organik","landArea":"2,4 Hektar","landOwnership":"Milik Sendiri","weeklyCapacity":"850 kg / minggu","registrationNumber":"NIB-3204-2023-0018","bankName":"BRI","bankAccountNumber":"040801001892501","bankAccountHolder":"Budi Santoso","ktpPhotoUrl":"assets/images/tomat_ceri_organik_1796308317467.jpg","farmPhotoUrl":"assets/images/bayam_organik_segar_1796308316097.jpg","supportingDocUrl":"assets/images/kentang_granola_panen_1796308317246.jpg","agreementAccepted":true}'::jsonb, 0),
	('CMP-000002', 'Tani Lestari', 'petani', 'Hidroponik', 'Dewi Anggraini', '0812-9988-1122', 'Lembang, Bandung Barat', 'Bandung Barat', 14, 'Selada Romaine, Sayur Hidroponik', '05:00 - 16:00 WIB', 96, 'verified', 'Instalasi greenhouse hidroponik Lembang terverifikasi.', '{"nik":"3217014809900002","farmCategory":"Hidroponik","landArea":"1.800 m² Greenhouse","landOwnership":"Milik Sendiri","weeklyCapacity":"400 ikat / minggu","registrationNumber":"NIB-3217-2023-0104","bankName":"BCA","bankAccountNumber":"2830198841","bankAccountHolder":"Dewi Anggraini","ktpPhotoUrl":"assets/images/selada_romaine_segar_1796308316606.jpg","farmPhotoUrl":"assets/images/selada_romaine_segar_1796308316606.jpg","supportingDocUrl":"","agreementAccepted":true}'::jsonb, 0),
	('CMP-000003', 'Lahan Sejahtera', 'petani', 'Hortikultura', 'Asep Sunandar', '0813-4455-6677', 'Ciwidey, Bandung', 'Bandung', 24, 'Kentang Dieng, Strawberry', '06:00 - 16:00 WIB', 95, 'verified', 'Mitra kebun Ciwidey terverifikasi.', '{"nik":"3204391203820003","farmCategory":"Hortikultura","landArea":"1,8 Hektar","landOwnership":"Kelompok Tani / Gapoktan","weeklyCapacity":"500 kg / minggu","registrationNumber":"GAPOKTAN-CWD-014","bankName":"Bank Mandiri","bankAccountNumber":"1300018827411","bankAccountHolder":"Asep Sunandar","ktpPhotoUrl":"assets/images/kentang_granola_panen_1796308317246.jpg","farmPhotoUrl":"assets/images/kentang_granola_panen_1796308317246.jpg","supportingDocUrl":"","agreementAccepted":true}'::jsonb, 0),
	('CMP-000004', 'Sari Bumi', 'petani', 'Rempah Nusantara', 'Hendra Wijaya', '0815-7788-9900', 'Garut, Jawa Barat', 'Garut', 42, 'Jahe Merah, Rempah Dapur', '06:00 - 16:00 WIB', 97, 'verified', 'Gudang & pasokan rempah Garut terverifikasi.', '{"nik":"3205012007860004","farmCategory":"Rempah Nusantara","landArea":"1,5 Hektar","landOwnership":"Milik Sendiri","weeklyCapacity":"350 kg / minggu","registrationNumber":"NIB-3205-2024-0221","bankName":"BNI","bankAccountNumber":"0891223456","bankAccountHolder":"Hendra Wijaya","ktpPhotoUrl":"assets/images/jahe_merah_segar_1796308316619.jpg","farmPhotoUrl":"assets/images/jahe_merah_segar_1796308316619.jpg","supportingDocUrl":"","agreementAccepted":true}'::jsonb, 0),
	('CMP-000005', 'Lumbung Padi', 'petani', 'Padi & Beras', 'Ujang Rohman', '0817-2233-8899', 'Cianjur, Jawa Barat', 'Cianjur', 56, 'Beras Pandan Wangi, Beras Merah', '07:00 - 17:00 WIB', 99, 'verified', 'Penggilingan padi Cianjur terverifikasi.', '{"nik":"3203011004790005","farmCategory":"Padi & Beras","landArea":"4,0 Hektar","landOwnership":"Kelompok Tani / Gapoktan","weeklyCapacity":"2.000 kg / minggu","registrationNumber":"GAPOKTAN-CJR-008","bankName":"BRI","bankAccountNumber":"010501009912530","bankAccountHolder":"Ujang Rohman","ktpPhotoUrl":"assets/images/beras_pandan_wangi_1796308318076.jpg","farmPhotoUrl":"assets/images/beras_pandan_wangi_1796308318076.jpg","supportingDocUrl":"","agreementAccepted":true}'::jsonb, 0),
	('CMP-000006', 'Restoran Dapur Pagi', 'perusahaan', 'Restoran / Horeca', 'Rina Kusuma', '0811-2233-4455', 'Jl. Riau No. 45, Citarum, Kec. Bandung Wetan, Kota Bandung', 'Bandung', 0, '', '06:00 - 10:00 WIB', 100, 'verified', 'Usaha Horeca aktif dengan fasilitas Tempo 14 Hari terverifikasi.', '{}'::jsonb, 2500000),
	('CMP-000007', 'Supermarket Segar', 'perusahaan', 'Supermarket', 'Andi Pratama', '0811-8899-0011', 'Jl. Buah Batu No. 210, Kota Bandung', 'Bandung', 0, '', '05:30 - 11:00 WIB', 100, 'verified', 'Mitra ritel modern terverifikasi.', '{}'::jsonb, 5000000),
	('CMP-000008', 'Hotel Asri Bandung', 'perusahaan', 'Hotel', 'Chef Raka', '0811-7766-5544', 'Jl. Asia Afrika No. 88, Bandung', 'Bandung', 0, '', '06:00 - 09:30 WIB', 100, 'verified', 'Mitra perhotelan terverifikasi.', '{}'::jsonb, 3500000),
	('CMP-000009', 'Kebun Organik Ciwidey', 'petani', 'Sayur Organik', 'Dedi Mulyana', '0819-3344-5566', 'Rancabali, Ciwidey, Bandung', 'Bandung', 28, 'Wortel Baby Organik, Brokoli Dataran Tinggi', '06:00 - 16:00 WIB', 100, 'pending', 'Menunggu pemeriksaan foto kebun & bukti timbang oleh Admin sebelum tayang di katalog.', '{"nik":"3204401908880009","farmCategory":"Sayur Organik","landArea":"1,2 Hektar","landOwnership":"Milik Sendiri","weeklyCapacity":"300 kg / minggu","registrationNumber":"KT-RANCABALI-09","bankName":"BRI","bankAccountNumber":"040801029944509","bankAccountHolder":"Dedi Mulyana","ktpPhotoUrl":"assets/images/kentang_granola_panen_1796308317246.jpg","farmPhotoUrl":"assets/images/bayam_organik_segar_1796308316097.jpg","supportingDocUrl":"assets/images/tomat_ceri_organik_1796308317467.jpg","agreementAccepted":true}'::jsonb, 0);

-- 2. USERS (hash scrypt untuk kata sandi '123456' pada semua akun testing termasuk Admin)
INSERT INTO users (user_id, company_id, user_name, user_email, user_password, user_role) VALUES
	('USR-000001', 'CMP-000001', 'Budi Santoso', 'petani@kebunharmoni.id', 'scrypt$16384$8$1$cb2e0dfdfec6c2449a097d7c5432390e$b45a118c2519d6db5c3dc7f9a68267782feabc3b3e84a92a4c55bfb4c9dcedb1', 'petani'),
	('USR-000002', 'CMP-000002', 'Dewi Anggraini', 'dewi@tanilestari.id', 'scrypt$16384$8$1$ce19c94fb9e82702872f327f5eb1fe52$8e7668a3468c38d1eb5879cca87ae9d71ab6764bb060a9c1deca398db74a3da7', 'petani'),
	('USR-000003', 'CMP-000003', 'Asep Sunandar', 'asep@lahansejahtera.id', 'scrypt$16384$8$1$0d937427ff4af85e62429276c554c2d1$7ef02d1dddb120a05e2ebd97d47bbe06da285c2836758d326a055ef65af605b2', 'petani'),
	('USR-000004', 'CMP-000004', 'Hendra Wijaya', 'hendra@saribumi.id', 'scrypt$16384$8$1$e0dd003def96f8f76f833d0587879140$28e4d61722fc206c4b4baf65f2367ba08d41c6a762a711e52435581651742394', 'petani'),
	('USR-000005', 'CMP-000005', 'Ujang Rohman', 'ujang@lumbungpadi.id', 'scrypt$16384$8$1$938be4482b9fe59dbda535acb3c5f45b$7d048740f48fd667ec760cbcb27386820a2a97fde0caec379f09ad32a8a267d8', 'petani'),
	('USR-000006', 'CMP-000006', 'Restoran Dapur Pagi', 'buyer@dapurpagi.id', 'scrypt$16384$8$1$d87e3244c23fab80b3b092fc466d6aba$1aab032aef52059d5d17c8ae40cd8290a54d17645d62c033c700d7bafc10227e', 'pembeli'),
	('USR-000007', 'CMP-000007', 'Supermarket Segar', 'buyer@supermarketsegar.id', 'scrypt$16384$8$1$f2e48ebf55e12b95d004ea70dc16a9b7$a2745525406223c5abe106ec816d8df429ee495cf13e8252f1a41ae61af11a02', 'pembeli'),
	('USR-000008', 'CMP-000008', 'Hotel Asri Bandung', 'buyer@hotelasri.id', 'scrypt$16384$8$1$613e9d6f3d01b85dfb16fe4461e581c7$0900476c8ee671428b8152cd9a8fd091f8e22cb41995befe5893dc16e0352cee', 'pembeli'),
	('USR-000009', 'CMP-000009', 'Dedi Mulyana', 'dedi@kebunciwidey.id', 'scrypt$16384$8$1$4791fdc9c8d7ebaf1e7aff9e48a7596d$979396a45f4e211fa83fbd7bd21e6891d3fa8aafa8f55c9dfdf9884d32602b2e', 'petani'),
	('USR-000010', NULL, 'Admin Pengawas Platform', 'admin@kebunharmoni.id', 'scrypt$16384$8$1$f2214a8a27614114d8d71220a445d3a3$143972945747ede24888e6c16071da6a8d56029802a25c61fbd19e751fe05401', 'admin');

-- 3. ALAMAT PENGIRIMAN PEMBELI
INSERT INTO buyer_addresses (address_id, buyer_user_id, address_text, is_default, sort_order) VALUES
	('ADR-000001', 'USR-000006', 'Jl. Riau No. 45, Citarum, Kec. Bandung Wetan, Kota Bandung', TRUE, 1),
	('ADR-000002', 'USR-000006', 'Gudang Dapur Cabang Dago — Jl. Ir. H. Juanda No. 118, Bandung', FALSE, 2),
	('ADR-000003', 'USR-000007', 'Jl. Buah Batu No. 210, Kota Bandung', TRUE, 1),
	('ADR-000004', 'USR-000008', 'Jl. Asia Afrika No. 88, Bandung', TRUE, 1);

-- 4. KATALOG KOMODITAS & STOK (gabungan kategori, produk, stok, listing)
INSERT INTO listings (
	listing_id, company_id, product_name, product_category, sub_category, product_unit,
	stock_qty, stock_reserved, listing_price, listing_min_order, listing_status,
	harvest_date, shelf_life, photo_url, auto_deduct_stock, description
) VALUES
	('LST-000001', 'CMP-000001', 'Tomat Ceri Organik', 'Sayur', 'Sayur Buah', 'kg', 180, 45, 24000, 10, 'ready', CURRENT_DATE - 3, '6-8 hari suhu ruang sejuk / 14 hari chiller', 'assets/images/tomat_ceri_organik_1796308317467.jpg', TRUE, 'Tomat ceri merah manis dipetik pagi hari dari greenhouse Blok A Pangalengan tanpa pestisida kimia sintetis. Cocok untuk salad bar, garnish restoran, dan display ritel modern.'),
	('LST-000002', 'CMP-000001', 'Bayam Hijau Organik', 'Sayur', 'Sayur Daun', 'ikat', 21, 10, 6500, 5, 'ready', CURRENT_DATE - 2, '3-4 hari dalam chiller 4°C', 'assets/images/bayam_organik_segar_1796308316097.jpg', TRUE, 'Bayam hijau akar bersih berdaun lebar dan renyah, dipanen subuh dan langsung didinginkan sebelum kirim.'),
	('LST-000003', 'CMP-000001', 'Kentang Granola Grade A', 'Sayur', 'Umbi-umbian', 'kg', 320, 90, 16500, 20, 'ready', CURRENT_DATE - 3, '21-30 hari di tempat kering berventilasi', 'assets/images/kentang_granola_panen_1796308317246.jpg', TRUE, 'Kentang Granola dataran tinggi ukuran seragam (6-8 umbi/kg), sudah disortir dan dibersihkan dari tanah.'),
	('LST-000004', 'CMP-000001', 'Tomat Ceri Kuning (Pre-Order)', 'Buah', 'Sayur Buah', 'kg', 95, 0, 29000, 10, 'preorder', CURRENT_DATE + 4, '7-9 hari suhu sejuk', 'assets/images/tomat_ceri_organik_1796308317467.jpg', TRUE, 'Jadwal panen Blok B mendatang. Warna kuning cerah tingkat kemanisan Brix tinggi, khusus pemesanan awal B2B.'),
	('LST-000005', 'CMP-000002', 'Selada Romaine Hidroponik', 'Sayur', 'Sayur Daun', 'ikat', 160, 20, 11000, 10, 'ready', CURRENT_DATE, '5-7 hari di chiller 2-5°C', 'assets/images/selada_romaine_segar_1796308316606.jpg', TRUE, 'Selada Romaine renyah ditanam dengan sistem hidroponik NFT Lembang, bebas residu tanah dan ulat.'),
	('LST-000006', 'CMP-000004', 'Jahe Merah Tua Segar', 'Rempah', 'Rempah Rimpang', 'kg', 85, 0, 34000, 5, 'ready', CURRENT_DATE - 1, '20-30 hari di tempat teduh', 'assets/images/jahe_merah_segar_1796308316619.jpg', TRUE, 'Jahe merah umur panen 10 bulan dari lereng Garut dengan aroma pedas kuat dan minyak atsiri tinggi.'),
	('LST-000007', 'CMP-000005', 'Beras Pandan Wangi Cianjur (25 kg)', 'Beras & Biji', 'Beras Premium', 'karung', 42, 0, 365000, 1, 'ready', CURRENT_DATE - 4, '4-6 bulan di gudang kering', 'assets/images/beras_pandan_wangi_1796308318076.jpg', TRUE, 'Beras Pandan Wangi asli gilingan baru dari sawah Cianjur. Pulen alami, tanpa pemutih dan pengawet.'),
	('LST-000008', 'CMP-000003', 'Kentang Baby Mentega (Pre-Order)', 'Buah', 'Umbi-umbian', 'peti', 8, 0, 185000, 2, 'preorder', CURRENT_DATE + 3, '14-20 hari', 'assets/images/kentang_granola_panen_1796308317246.jpg', TRUE, 'Kentang baby ukuran seragam per peti 15 kg untuk panggang atau tumis hotel.'),
	('LST-000009', 'CMP-000009', 'Wortel Baby Organik Ciwidey', 'Sayur', 'Umbi-umbian', 'kg', 60, 0, 19500, 10, 'ready', CURRENT_DATE, '10-14 hari chiller', 'assets/images/kentang_granola_panen_1796308317246.jpg', TRUE, 'Wortel baby manis panen pagi dari Rancabali Ciwidey, siap kirim setelah verifikasi mitra kebun disetujui Admin.');

-- 5. PEMASOK FAVORIT BUYER DEMO
INSERT INTO favorite_farmers (favorite_id, buyer_user_id, company_id) VALUES
	('FAV-000001', 'USR-000006', 'CMP-000001'),
	('FAV-000002', 'USR-000006', 'CMP-000002');

-- 6. PESANAN (termasuk waktu pelunasan payment_paid_at)
INSERT INTO orders (
	order_id, buyer_id, company_id, order_status, fulfillment_method, payment_method, payment_status,
	payment_paid_at, subtotal, shipping_fee, total_amount, delivery_date, time_slot, order_address,
	order_notes, tracking_note, tempo_due_date, payment_proof_url, payment_proof_note,
	payment_proof_uploaded_at, received_by_name, delivery_proof_url, delivered_confirmed_at,
	finance_recorded, order_created_at
) VALUES
	('ORD-002084', 'USR-000006', 'CMP-000001', 'baru', 'delivery', 'transfer', 'belum_bayar', NULL, 665000, 20000, 685000, CURRENT_DATE + 1, '06:00 - 09:00', 'Jl. Riau No. 45, Citarum, Kec. Bandung Wetan, Kota Bandung', 'Mohon kirim sebelum jam 07.30 lewat pintu dapur belakang.', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, FALSE, NOW() - INTERVAL '1 hour'),
	('ORD-002082', 'USR-000007', 'CMP-000001', 'dikonfirmasi', 'delivery', 'tempo', 'tempo', NULL, 990000, 0, 990000, CURRENT_DATE + 1, '09:00 - 12:00', 'Jl. Buah Batu No. 210, Kota Bandung', 'Sertakan nota rangkap dua untuk tim gudang.', 'Pesanan dikonfirmasi, jadwal panen subuh pukul 05.00 WIB.', CURRENT_DATE + 13, NULL, NULL, NULL, NULL, NULL, NULL, FALSE, NOW() - INTERVAL '1 day'),
	('ORD-002081', 'USR-000006', 'CMP-000001', 'dikemas', 'delivery', 'cod', 'belum_bayar', NULL, 495000, 20000, 515000, CURRENT_DATE, '06:00 - 09:00', 'Jl. Riau No. 45, Citarum, Kec. Bandung Wetan, Kota Bandung', 'Ukuran kentang sedang seragam.', 'Sedang disortir & dikemas dalam peti berventilasi.', NULL, NULL, NULL, NULL, NULL, NULL, NULL, FALSE, NOW() - INTERVAL '1 day'),
	('ORD-002079', 'USR-000006', 'CMP-000001', 'dikirim', 'delivery', 'transfer', 'lunas', NOW() - INTERVAL '2 days', 480000, 15000, 495000, CURRENT_DATE, '06:00 - 09:00', 'Jl. Riau No. 45, Citarum, Kec. Bandung Wetan, Kota Bandung', 'Langsung taruh di meja penerimaan barang.', 'Kurir kebun sedang dalam perjalanan menuju Jl. Riau.', NULL, 'assets/images/tomat_ceri_organik_1796308317467.jpg', 'Transfer BCA a.n Restoran Dapur Pagi #REF-2079', NOW() - INTERVAL '2 days', NULL, NULL, NULL, FALSE, NOW() - INTERVAL '2 days'),
	('ORD-002072', 'USR-000006', 'CMP-000002', 'dikirim', 'delivery', 'transfer', 'belum_bayar', NULL, 220000, 15000, 235000, CURRENT_DATE, '06:00 - 09:00', 'Jl. Riau No. 45, Citarum, Kec. Bandung Wetan, Kota Bandung', 'Pastikan akar masih lembab.', 'Armada pickup Lembang estimasi tiba pukul 08.15 WIB.', NULL, NULL, NULL, NULL, NULL, NULL, NULL, FALSE, NOW() - INTERVAL '2 days'),
	('ORD-002071', 'USR-000008', 'CMP-000001', 'selesai', 'delivery', 'transfer', 'lunas', NOW() - INTERVAL '5 days', 1500000, 0, 1500000, CURRENT_DATE - 5, '06:00 - 09:00', 'Jl. Asia Afrika No. 88, Bandung', 'Pengiriman mingguan banquet kitchen.', 'Barang diterima baik oleh Chef Raka.', NULL, 'assets/images/kentang_granola_panen_1796308317246.jpg', 'Transfer Mandiri Hotel Asri', NOW() - INTERVAL '6 days', 'Chef Raka (Head Chef)', 'assets/images/tomat_ceri_organik_1796308317467.jpg', NOW() - INTERVAL '5 days', TRUE, NOW() - INTERVAL '6 days'),
	('ORD-002065', 'USR-000006', 'CMP-000001', 'selesai', 'delivery', 'transfer', 'lunas', NOW() - INTERVAL '8 days', 438000, 15000, 453000, CURRENT_DATE - 8, '06:00 - 09:00', 'Jl. Riau No. 45, Citarum, Kec. Bandung Wetan, Kota Bandung', 'Pesanan rutin akhir pekan.', 'Diterima oleh tim dapur pagi.', NULL, 'assets/images/bayam_organik_segar_1796308316097.jpg', 'Transfer BCA Dapur Pagi', NOW() - INTERVAL '9 days', 'Rina Kusuma', 'assets/images/bayam_organik_segar_1796308316097.jpg', NOW() - INTERVAL '8 days', TRUE, NOW() - INTERVAL '9 days');

-- 7. DETAIL ITEM PESANAN
INSERT INTO order_items (order_item_id, order_id, listing_id, product_name, item_qty, item_price) VALUES
	('ITM-000001', 'ORD-002084', 'LST-000001', 'Tomat Ceri Organik', 25, 24000),
	('ITM-000002', 'ORD-002084', 'LST-000002', 'Bayam Hijau Organik', 10, 6500),
	('ITM-000003', 'ORD-002082', 'LST-000003', 'Kentang Granola Grade A', 60, 16500),
	('ITM-000004', 'ORD-002081', 'LST-000003', 'Kentang Granola Grade A', 30, 16500),
	('ITM-000005', 'ORD-002079', 'LST-000001', 'Tomat Ceri Organik', 20, 24000),
	('ITM-000006', 'ORD-002072', 'LST-000005', 'Selada Romaine Hidroponik', 20, 11000),
	('ITM-000007', 'ORD-002071', 'LST-000001', 'Tomat Ceri Organik', 35, 24000),
	('ITM-000008', 'ORD-002071', 'LST-000003', 'Kentang Granola Grade A', 40, 16500),
	('ITM-000009', 'ORD-002065', 'LST-000001', 'Tomat Ceri Organik', 15, 24000),
	('ITM-000010', 'ORD-002065', 'LST-000002', 'Bayam Hijau Organik', 12, 6500);

-- 8. RIWAYAT MUTASI STOK PESANAN SELESAI
INSERT INTO stock_movements (movement_id, listing_id, order_id, movement_type, movement_qty, movement_note, movement_date) VALUES
	('MOV-000001', 'LST-000001', 'ORD-002071', 'keluar', 35, 'Penjualan pesanan selesai ORD-002071', NOW() - INTERVAL '5 days'),
	('MOV-000002', 'LST-000003', 'ORD-002071', 'keluar', 40, 'Penjualan pesanan selesai ORD-002071', NOW() - INTERVAL '5 days'),
	('MOV-000003', 'LST-000001', 'ORD-002065', 'keluar', 15, 'Penjualan pesanan selesai ORD-002065', NOW() - INTERVAL '8 days'),
	('MOV-000004', 'LST-000002', 'ORD-002065', 'keluar', 12, 'Penjualan pesanan selesai ORD-002065', NOW() - INTERVAL '8 days');

-- 9. ULASAN PESANAN
INSERT INTO order_reviews (review_id, order_id, rating, tags, comment, verified_items, verified_freshness, submitted_at) VALUES
	('RVW-000001', 'ORD-002071', 5, '["Segar","Tepat Waktu","Berat Sesuai"]'::jsonb, 'Kualitas konsisten dan komunikasi cepat.', TRUE, TRUE, CURRENT_DATE - 5),
	('RVW-000002', 'ORD-002065', 5, '["Segar","Kemasan Rapi"]'::jsonb, 'Bayam sangat segar dan tomat manis.', TRUE, TRUE, CURRENT_DATE - 8);

-- 10. BUKU KAS TRANSAKSI KEBUN HARMONI
INSERT INTO transactions (tx_id, company_id, tx_type, tx_category, tx_amount, tx_date, linked_ref, tx_note, is_auto_from_order) VALUES
	('TRX-000001', 'CMP-000001', 'income', 'Penjualan Pesanan', 1500000, CURRENT_DATE - 5, 'ORD-002071', 'Pembayaran otomatis pesanan selesai dari Hotel Asri Bandung', TRUE),
	('TRX-000002', 'CMP-000001', 'income', 'Penjualan Pesanan', 453000, CURRENT_DATE - 8, 'ORD-002065', 'Pembayaran otomatis pesanan selesai dari Restoran Dapur Pagi', TRUE),
	('TRX-000003', 'CMP-000001', 'income', 'Penjualan Langsung', 820000, CURRENT_DATE - 2, NULL, 'Penjualan langsung panen kentang di pasar induk Pangalengan', FALSE),
	('TRX-000004', 'CMP-000001', 'expense', 'Pupuk & Pestisida', 340000, CURRENT_DATE - 1, NULL, 'Pupuk kompos organik & agen hayati Trichoderma untuk Blok A & B', FALSE),
	('TRX-000005', 'CMP-000001', 'expense', 'Upah Tenaga Kerja', 450000, CURRENT_DATE - 2, NULL, 'Upah 3 pekerja harian panen pagi dan sortir peti', FALSE),
	('TRX-000006', 'CMP-000001', 'expense', 'Transportasi/Ongkir', 180000, CURRENT_DATE - 4, NULL, 'BBM mobil bak pengiriman rute Pangalengan - Bandung', FALSE),
	('TRX-000007', 'CMP-000001', 'expense', 'Bibit', 260000, CURRENT_DATE - 11, NULL, 'Bibit unggul bayam hijau & benih tomat ceri kuning Blok B', FALSE);

COMMIT;
