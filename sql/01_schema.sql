-- ============================================================================
-- KEBUN HARMONI - SKEMA DATABASE POSTGRESQL (VERSI RAMPING 12 TABEL)
-- Jalankan pada database kosong / setelah membersihkan schema public:
--   psql -U postgres -d ArvaFrontier_Database -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
--   psql -U postgres -d ArvaFrontier_Database -f sql/01_schema.sql
--   psql -U postgres -d ArvaFrontier_Database -f sql/02_seed.sql
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
	NEW.updated_at = NOW();
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE SEQUENCE IF NOT EXISTS seq_company	START 100;
CREATE SEQUENCE IF NOT EXISTS seq_user		START 100;
CREATE SEQUENCE IF NOT EXISTS seq_address	START 100;
CREATE SEQUENCE IF NOT EXISTS seq_listing	START 100;
CREATE SEQUENCE IF NOT EXISTS seq_favorite	START 100;
CREATE SEQUENCE IF NOT EXISTS seq_order		START 3000;
CREATE SEQUENCE IF NOT EXISTS seq_item		START 100;
CREATE SEQUENCE IF NOT EXISTS seq_review	START 100;
CREATE SEQUENCE IF NOT EXISTS seq_complaint	START 100;
CREATE SEQUENCE IF NOT EXISTS seq_movement	START 100;
CREATE SEQUENCE IF NOT EXISTS seq_tx		START 100;
CREATE SEQUENCE IF NOT EXISTS seq_audit		START 100;
CREATE SEQUENCE IF NOT EXISTS seq_price_hist	START 100;

CREATE TABLE IF NOT EXISTS companies(
	company_id			CHAR(10)		PRIMARY KEY DEFAULT ('CMP-' || LPAD(nextval('seq_company')::TEXT, 6, '0')),
	company_name		VARCHAR(150)	NOT NULL,
	company_type		VARCHAR(20)		NOT NULL CHECK (company_type IN ('petani', 'perusahaan')),
	business_category	VARCHAR(80)		NOT NULL DEFAULT 'Pertanian',
	owner_name			VARCHAR(100),
	company_phone		VARCHAR(30),
	company_address		TEXT,
	city				VARCHAR(100)	NOT NULL DEFAULT 'Bandung',
	distance_km			INTEGER			NOT NULL DEFAULT 18 CHECK (distance_km >= 0),
	main_commodities	TEXT			NOT NULL DEFAULT '',
	receiving_hours		VARCHAR(60)		NOT NULL DEFAULT '06:00 - 10:00 WIB',
	on_time_rate		SMALLINT		NOT NULL DEFAULT 98 CHECK (on_time_rate BETWEEN 0 AND 100),
	account_status		VARCHAR(20)		NOT NULL DEFAULT 'aktif' CHECK (account_status IN ('aktif', 'peringatan', 'diblokir')),
	ban_reason			TEXT,
	banned_at			TIMESTAMPTZ,
	verification_status	VARCHAR(20)		NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected')),
	verification_note	TEXT,
	verification_data	JSONB			NOT NULL DEFAULT '{}'::jsonb,
	tempo_limit			DECIMAL(15,2)	NOT NULL DEFAULT 0 CHECK (tempo_limit >= 0),
	created_at			TIMESTAMPTZ		NOT NULL DEFAULT NOW(),
	updated_at			TIMESTAMPTZ		NOT NULL DEFAULT NOW(),

	CONSTRAINT chk_company_id
	CHECK (company_id ~ '^CMP-[0-9]{6}$'),

	CONSTRAINT chk_company_ban
	CHECK (
		(account_status = 'diblokir' AND ban_reason IS NOT NULL AND banned_at IS NOT NULL)
		OR
		(account_status <> 'diblokir' AND ban_reason IS NULL AND banned_at IS NULL)
	),

	CONSTRAINT chk_company_tempo_role
	CHECK (company_type = 'perusahaan' OR tempo_limit = 0)
);

CREATE TABLE IF NOT EXISTS users(
	user_id			CHAR(10)		PRIMARY KEY DEFAULT ('USR-' || LPAD(nextval('seq_user')::TEXT, 6, '0')),
	company_id		CHAR(10),
	user_name		VARCHAR(100)	NOT NULL,
	user_email		VARCHAR(120)	NOT NULL UNIQUE,
	user_password	VARCHAR(255)	NOT NULL,
	user_role		VARCHAR(15)		NOT NULL CHECK (user_role IN ('admin', 'petani', 'petugas', 'pembeli')),
	user_active		BOOLEAN			NOT NULL DEFAULT TRUE,
	created_at		TIMESTAMPTZ		NOT NULL DEFAULT NOW(),
	updated_at		TIMESTAMPTZ		NOT NULL DEFAULT NOW(),

	CONSTRAINT chk_user_id
	CHECK (user_id ~ '^USR-[0-9]{6}$'),

	CONSTRAINT chk_user_email
	CHECK (user_email LIKE '_%@_%._%' AND user_email = LOWER(user_email)),

	CONSTRAINT chk_user_company
	CHECK (
		(user_role IN ('petani', 'petugas') AND company_id IS NOT NULL)
		OR
		(user_role = 'pembeli')
		OR
		(user_role = 'admin' AND company_id IS NULL)
	),

	CONSTRAINT fk_user_company
	FOREIGN KEY (company_id)
	REFERENCES companies (company_id)
	ON UPDATE CASCADE
	ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS buyer_addresses(
	address_id		CHAR(10)		PRIMARY KEY DEFAULT ('ADR-' || LPAD(nextval('seq_address')::TEXT, 6, '0')),
	buyer_user_id	CHAR(10)		NOT NULL,
	address_text	TEXT			NOT NULL,
	is_default		BOOLEAN			NOT NULL DEFAULT FALSE,
	sort_order		INTEGER			NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
	created_at		TIMESTAMPTZ		NOT NULL DEFAULT NOW(),

	CONSTRAINT chk_address_id
	CHECK (address_id ~ '^ADR-[0-9]{6}$'),

	CONSTRAINT fk_address_buyer
	FOREIGN KEY (buyer_user_id)
	REFERENCES users (user_id)
	ON UPDATE CASCADE
	ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS unq_buyer_default_address
ON buyer_addresses (buyer_user_id) WHERE is_default = TRUE;

CREATE TABLE IF NOT EXISTS listings(
	listing_id			CHAR(10)		PRIMARY KEY DEFAULT ('LST-' || LPAD(nextval('seq_listing')::TEXT, 6, '0')),
	company_id			CHAR(10)		NOT NULL,
	product_name		VARCHAR(150)	NOT NULL,
	product_category	VARCHAR(30)		NOT NULL CHECK (product_category IN ('Sayur', 'Buah', 'Rempah', 'Beras & Biji')),
	sub_category		VARCHAR(80)		NOT NULL DEFAULT 'Sayur Segar',
	product_unit		VARCHAR(20)		NOT NULL DEFAULT 'kg' CHECK (product_unit IN ('kg', 'ikat', 'karung', 'peti')),
	stock_qty			DECIMAL(12,2)	NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
	stock_reserved		DECIMAL(12,2)	NOT NULL DEFAULT 0 CHECK (stock_reserved >= 0),
	stock_available		DECIMAL(12,2)	GENERATED ALWAYS AS (stock_qty - stock_reserved) STORED,
	listing_price		DECIMAL(15,2)	NOT NULL CHECK (listing_price > 0),
	listing_min_order	DECIMAL(12,2)	NOT NULL DEFAULT 1 CHECK (listing_min_order > 0),
	listing_status		VARCHAR(15)		NOT NULL DEFAULT 'ready' CHECK (listing_status IN ('ready', 'preorder')),
	harvest_date		DATE			NOT NULL DEFAULT CURRENT_DATE,
	shelf_life			VARCHAR(150)	NOT NULL DEFAULT '5-7 hari penyimpanan sejuk',
	photo_url			TEXT			NOT NULL DEFAULT '',
	auto_deduct_stock	BOOLEAN			NOT NULL DEFAULT TRUE,
	description			TEXT			NOT NULL DEFAULT '',
	listing_active		BOOLEAN			NOT NULL DEFAULT TRUE,
	moderation_status	VARCHAR(20)		NOT NULL DEFAULT 'active' CHECK (moderation_status IN ('active', 'taken_down')),
	moderation_reason	TEXT,
	created_at			TIMESTAMPTZ		NOT NULL DEFAULT NOW(),
	updated_at			TIMESTAMPTZ		NOT NULL DEFAULT NOW(),

	CONSTRAINT chk_listing_id
	CHECK (listing_id ~ '^LST-[0-9]{6}$'),

	CONSTRAINT chk_stock_reserved
	CHECK (stock_reserved <= stock_qty),

	CONSTRAINT chk_listing_moderation
	CHECK (moderation_status <> 'taken_down' OR moderation_reason IS NOT NULL),

	CONSTRAINT fk_listing_company
	FOREIGN KEY (company_id)
	REFERENCES companies (company_id)
	ON UPDATE CASCADE
	ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS favorite_farmers(
	favorite_id		CHAR(10)		PRIMARY KEY DEFAULT ('FAV-' || LPAD(nextval('seq_favorite')::TEXT, 6, '0')),
	buyer_user_id	CHAR(10)		NOT NULL,
	company_id		CHAR(10)		NOT NULL,
	saved_at		TIMESTAMPTZ		NOT NULL DEFAULT NOW(),

	CONSTRAINT chk_favorite_id
	CHECK (favorite_id ~ '^FAV-[0-9]{6}$'),

	CONSTRAINT fk_favorite_buyer
	FOREIGN KEY (buyer_user_id)
	REFERENCES users (user_id)
	ON UPDATE CASCADE
	ON DELETE CASCADE,

	CONSTRAINT fk_favorite_company
	FOREIGN KEY (company_id)
	REFERENCES companies (company_id)
	ON UPDATE CASCADE
	ON DELETE CASCADE,

	CONSTRAINT unq_favorite_farmer
	UNIQUE (buyer_user_id, company_id)
);

CREATE TABLE IF NOT EXISTS orders(
	order_id					CHAR(10)		PRIMARY KEY DEFAULT ('ORD-' || LPAD(nextval('seq_order')::TEXT, 6, '0')),
	buyer_id					CHAR(10)		NOT NULL,
	company_id					CHAR(10)		NOT NULL,
	order_status				VARCHAR(15)		NOT NULL DEFAULT 'baru' CHECK (order_status IN ('menunggu', 'baru', 'dikonfirmasi', 'dikemas', 'dikirim', 'selesai', 'dibatalkan', 'komplain')),
	fulfillment_method			VARCHAR(15)		NOT NULL DEFAULT 'delivery' CHECK (fulfillment_method IN ('delivery', 'pickup')),
	payment_method				VARCHAR(15)		NOT NULL DEFAULT 'transfer' CHECK (payment_method IN ('transfer', 'cod', 'tempo')),
	payment_status				VARCHAR(15)		NOT NULL DEFAULT 'belum_bayar' CHECK (payment_status IN ('belum_bayar', 'tempo', 'lunas')),
	payment_paid_at				TIMESTAMPTZ,
	subtotal					DECIMAL(15,2)	NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
	shipping_fee				DECIMAL(15,2)	NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
	total_amount				DECIMAL(15,2)	NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
	delivery_date				DATE			NOT NULL DEFAULT (CURRENT_DATE + 1),
	time_slot					VARCHAR(40)		NOT NULL DEFAULT '06:00 - 09:00',
	order_address				TEXT			NOT NULL,
	order_notes					TEXT			NOT NULL DEFAULT '',
	rejection_reason			TEXT,
	tracking_note				TEXT,
	tempo_due_date				DATE,
	payment_proof_url			TEXT,
	payment_proof_note			TEXT,
	payment_proof_uploaded_at	TIMESTAMPTZ,
	delivery_proof_url			TEXT,
	delivery_proof_note			TEXT,
	received_by_name			VARCHAR(120),
	delivered_confirmed_at		TIMESTAMPTZ,
	finance_recorded			BOOLEAN			NOT NULL DEFAULT FALSE,
	order_created_at			TIMESTAMPTZ		NOT NULL DEFAULT NOW(),
	updated_at					TIMESTAMPTZ		NOT NULL DEFAULT NOW(),

	CONSTRAINT chk_order_id
	CHECK (order_id ~ '^ORD-[0-9]{6}$'),

	CONSTRAINT chk_order_total
	CHECK (total_amount = subtotal + shipping_fee),

	CONSTRAINT chk_order_pickup_fee
	CHECK (shipping_fee = 0 OR fulfillment_method = 'delivery'),

	CONSTRAINT chk_order_paid_at
	CHECK (payment_status <> 'lunas' OR payment_paid_at IS NOT NULL),

	CONSTRAINT chk_order_tempo_due
	CHECK (
		(payment_method = 'tempo' AND tempo_due_date IS NOT NULL)
		OR
		(payment_method <> 'tempo' AND tempo_due_date IS NULL)
	),

	CONSTRAINT chk_order_reject
	CHECK (order_status <> 'dibatalkan' OR rejection_reason IS NOT NULL),

	CONSTRAINT fk_order_buyer
	FOREIGN KEY (buyer_id)
	REFERENCES users (user_id)
	ON UPDATE CASCADE
	ON DELETE RESTRICT,

	CONSTRAINT fk_order_company
	FOREIGN KEY (company_id)
	REFERENCES companies (company_id)
	ON UPDATE CASCADE
	ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS order_items(
	order_item_id	CHAR(10)		PRIMARY KEY DEFAULT ('ITM-' || LPAD(nextval('seq_item')::TEXT, 6, '0')),
	order_id		CHAR(10)		NOT NULL,
	listing_id		CHAR(10)		NOT NULL,
	product_name	VARCHAR(180)	NOT NULL DEFAULT '',
	item_qty		DECIMAL(12,2)	NOT NULL CHECK (item_qty > 0),
	item_price		DECIMAL(15,2)	NOT NULL DEFAULT 0 CHECK (item_price >= 0),

	CONSTRAINT chk_order_item_id
	CHECK (order_item_id ~ '^ITM-[0-9]{6}$'),

	CONSTRAINT fk_item_order
	FOREIGN KEY (order_id)
	REFERENCES orders (order_id)
	ON UPDATE CASCADE
	ON DELETE CASCADE,

	CONSTRAINT fk_item_listing
	FOREIGN KEY (listing_id)
	REFERENCES listings (listing_id)
	ON UPDATE CASCADE
	ON DELETE RESTRICT,

	CONSTRAINT unq_order_listing
	UNIQUE (order_id, listing_id)
);

CREATE TABLE IF NOT EXISTS order_reviews(
	review_id			CHAR(10)		PRIMARY KEY DEFAULT ('RVW-' || LPAD(nextval('seq_review')::TEXT, 6, '0')),
	order_id			CHAR(10)		NOT NULL,
	rating				SMALLINT		NOT NULL CHECK (rating BETWEEN 1 AND 5),
	tags				JSONB			NOT NULL DEFAULT '[]'::jsonb,
	comment				TEXT			NOT NULL DEFAULT '',
	verified_items		BOOLEAN			NOT NULL DEFAULT TRUE,
	verified_freshness	BOOLEAN			NOT NULL DEFAULT TRUE,
	submitted_at		DATE			NOT NULL DEFAULT CURRENT_DATE,
	created_at			TIMESTAMPTZ		NOT NULL DEFAULT NOW(),

	CONSTRAINT chk_review_id
	CHECK (review_id ~ '^RVW-[0-9]{6}$'),

	CONSTRAINT fk_review_order
	FOREIGN KEY (order_id)
	REFERENCES orders (order_id)
	ON UPDATE CASCADE
	ON DELETE CASCADE,

	CONSTRAINT unq_review_order
	UNIQUE (order_id)
);

CREATE TABLE IF NOT EXISTS order_complaints(
	complaint_id				CHAR(10)		PRIMARY KEY DEFAULT ('CPL-' || LPAD(nextval('seq_complaint')::TEXT, 6, '0')),
	order_id					CHAR(10)		NOT NULL,
	item_name					VARCHAR(180)	NOT NULL,
	affected_qty				DECIMAL(12,2)	NOT NULL CHECK (affected_qty > 0),
	category					VARCHAR(100)	NOT NULL,
	photo_url					TEXT			NOT NULL DEFAULT '',
	resolution_request			VARCHAR(20)		NOT NULL CHECK (resolution_request IN ('replace', 'refund')),
	description					TEXT			NOT NULL,
	submitted_at				DATE			NOT NULL DEFAULT CURRENT_DATE,
	farmer_resolution_status	VARCHAR(25)		NOT NULL DEFAULT 'pending' CHECK (farmer_resolution_status IN ('pending', 'replacement_sent', 'refund_approved', 'resolved')),
	farmer_response_note		TEXT,
	refund_amount				DECIMAL(15,2)	CHECK (refund_amount IS NULL OR refund_amount >= 0),
	resolved_at					DATE,
	admin_decision				VARCHAR(30)		CHECK (admin_decision IN ('refund_buyer', 'force_replace', 'dismiss_complaint')),
	admin_note					TEXT,
	admin_dismissed				BOOLEAN			NOT NULL DEFAULT FALSE,
	resolved_by_admin_at		DATE,
	stock_adjustment_type		VARCHAR(25)		CHECK (stock_adjustment_type IN ('restore', 'deduct_replacement', 'none')),
	stock_adjustment_qty		DECIMAL(12,2)	NOT NULL DEFAULT 0 CHECK (stock_adjustment_qty >= 0),
	updated_at					TIMESTAMPTZ		NOT NULL DEFAULT NOW(),

	CONSTRAINT chk_complaint_id
	CHECK (complaint_id ~ '^CPL-[0-9]{6}$'),

	CONSTRAINT chk_complaint_admin
	CHECK (admin_decision IS NULL OR (admin_note IS NOT NULL AND resolved_by_admin_at IS NOT NULL)),

	CONSTRAINT fk_complaint_order
	FOREIGN KEY (order_id)
	REFERENCES orders (order_id)
	ON UPDATE CASCADE
	ON DELETE CASCADE,

	CONSTRAINT unq_complaint_order
	UNIQUE (order_id)
);

CREATE TABLE IF NOT EXISTS stock_movements(
	movement_id		CHAR(10)		PRIMARY KEY DEFAULT ('MOV-' || LPAD(nextval('seq_movement')::TEXT, 6, '0')),
	listing_id		CHAR(10)		NOT NULL,
	order_id		CHAR(10),
	movement_type	VARCHAR(12)		NOT NULL CHECK (movement_type IN ('masuk', 'keluar', 'penyesuaian', 'rusak')),
	movement_qty	DECIMAL(12,2)	NOT NULL CHECK (movement_qty > 0),
	movement_note	TEXT,
	movement_date	TIMESTAMPTZ		NOT NULL DEFAULT NOW(),

	CONSTRAINT chk_movement_id
	CHECK (movement_id ~ '^MOV-[0-9]{6}$'),

	CONSTRAINT chk_mov_source
	CHECK (
		(movement_type = 'keluar' AND order_id IS NOT NULL)
		OR
		(movement_type IN ('masuk', 'penyesuaian', 'rusak') AND order_id IS NULL)
	),

	CONSTRAINT fk_mov_listing
	FOREIGN KEY (listing_id)
	REFERENCES listings (listing_id)
	ON UPDATE CASCADE
	ON DELETE CASCADE,

	CONSTRAINT fk_mov_order
	FOREIGN KEY (order_id)
	REFERENCES orders (order_id)
	ON UPDATE CASCADE
	ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS transactions(
	tx_id				CHAR(10)		PRIMARY KEY DEFAULT ('TRX-' || LPAD(nextval('seq_tx')::TEXT, 6, '0')),
	company_id			CHAR(10)		NOT NULL,
	tx_type				VARCHAR(10)		NOT NULL CHECK (tx_type IN ('income', 'expense')),
	tx_category			VARCHAR(80)		NOT NULL,
	tx_amount			DECIMAL(15,2)	NOT NULL CHECK (tx_amount > 0),
	tx_date				DATE			NOT NULL DEFAULT CURRENT_DATE,
	linked_ref			VARCHAR(30),
	tx_note				TEXT			NOT NULL DEFAULT '',
	is_auto_from_order	BOOLEAN			NOT NULL DEFAULT FALSE,
	created_at			TIMESTAMPTZ		NOT NULL DEFAULT NOW(),
	updated_at			TIMESTAMPTZ		NOT NULL DEFAULT NOW(),

	CONSTRAINT chk_tx_id
	CHECK (tx_id ~ '^TRX-[0-9]{6}$'),

	CONSTRAINT fk_tx_company
	FOREIGN KEY (company_id)
	REFERENCES companies (company_id)
	ON UPDATE CASCADE
	ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS admin_audit_logs(
	log_id			CHAR(10)		PRIMARY KEY DEFAULT ('AUD-' || LPAD(nextval('seq_audit')::TEXT, 6, '0')),
	admin_user_id	CHAR(10),
	admin_email		VARCHAR(120)	NOT NULL,
	action_type		VARCHAR(60)		NOT NULL,
	target_type		VARCHAR(40)		NOT NULL,
	target_id		VARCHAR(60)		NOT NULL,
	summary			TEXT			NOT NULL,
	before_value	JSONB			NOT NULL DEFAULT '{}'::jsonb,
	after_value		JSONB			NOT NULL DEFAULT '{}'::jsonb,
	ip_address		VARCHAR(64)		NOT NULL DEFAULT '',
	created_at		TIMESTAMPTZ		NOT NULL DEFAULT NOW(),

	CONSTRAINT chk_audit_log_id
	CHECK (log_id ~ '^AUD-[0-9]{6}$'),

	CONSTRAINT fk_audit_admin
	FOREIGN KEY (admin_user_id)
	REFERENCES users (user_id)
	ON UPDATE CASCADE
	ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS listing_price_history(
	price_hist_id	CHAR(10)		PRIMARY KEY DEFAULT ('PRC-' || LPAD(nextval('seq_price_hist')::TEXT, 6, '0')),
	listing_id		CHAR(10)		NOT NULL,
	old_price		DECIMAL(15,2)	NOT NULL CHECK (old_price > 0),
	new_price		DECIMAL(15,2)	NOT NULL CHECK (new_price > 0),
	changed_at		TIMESTAMPTZ		NOT NULL DEFAULT NOW(),

	CONSTRAINT chk_price_hist_id
	CHECK (price_hist_id ~ '^PRC-[0-9]{6}$'),

	CONSTRAINT fk_price_hist_listing
	FOREIGN KEY (listing_id)
	REFERENCES listings (listing_id)
	ON UPDATE CASCADE
	ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS unq_companies_farmer_nik
ON companies ((verification_data->>'nik'))
WHERE company_type = 'petani' AND COALESCE(verification_data->>'nik', '') <> '';

CREATE INDEX IF NOT EXISTS idx_companies_verif_data	ON companies USING GIN (verification_data);
CREATE INDEX IF NOT EXISTS idx_price_hist_listing	ON listing_price_history (listing_id, changed_at DESC);

CREATE INDEX IF NOT EXISTS idx_users_company		ON users (company_id);
CREATE INDEX IF NOT EXISTS idx_buyer_addr_user		ON buyer_addresses (buyer_user_id);
CREATE INDEX IF NOT EXISTS idx_listings_company		ON listings (company_id);
CREATE INDEX IF NOT EXISTS idx_listings_catalog		ON listings (company_id, product_category, listing_price)
	WHERE listing_active = TRUE AND moderation_status = 'active';
CREATE INDEX IF NOT EXISTS idx_fav_company			ON favorite_farmers (company_id);
CREATE INDEX IF NOT EXISTS idx_orders_buyer			ON orders (buyer_id);
CREATE INDEX IF NOT EXISTS idx_orders_company		ON orders (company_id);
CREATE INDEX IF NOT EXISTS idx_orders_created		ON orders (order_created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_active		ON orders (company_id, order_created_at DESC)
	WHERE order_status IN ('menunggu', 'baru', 'dikonfirmasi', 'dikemas', 'dikirim');
CREATE INDEX IF NOT EXISTS idx_order_items_order	ON order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_listing	ON order_items (listing_id);
CREATE INDEX IF NOT EXISTS idx_complaints_status	ON order_complaints (farmer_resolution_status);
CREATE INDEX IF NOT EXISTS idx_movements_listing	ON stock_movements (listing_id, movement_date DESC);
CREATE INDEX IF NOT EXISTS idx_movements_order		ON stock_movements (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_company	ON transactions (company_id, tx_date DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created	ON admin_audit_logs (created_at DESC);

DROP TRIGGER IF EXISTS trg_companies_updated_at ON companies;
CREATE TRIGGER trg_companies_updated_at
BEFORE UPDATE ON companies
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
BEFORE UPDATE ON users
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_listings_updated_at ON listings;
CREATE TRIGGER trg_listings_updated_at
BEFORE UPDATE ON listings
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_orders_updated_at ON orders;
CREATE TRIGGER trg_orders_updated_at
BEFORE UPDATE ON orders
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_order_complaints_updated_at ON order_complaints;
CREATE TRIGGER trg_order_complaints_updated_at
BEFORE UPDATE ON order_complaints
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_transactions_updated_at ON transactions;
CREATE TRIGGER trg_transactions_updated_at
BEFORE UPDATE ON transactions
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

CREATE OR REPLACE FUNCTION log_listing_price_change()
RETURNS TRIGGER AS $$
BEGIN
	IF NEW.listing_price IS DISTINCT FROM OLD.listing_price THEN
		INSERT INTO listing_price_history (listing_id, old_price, new_price)
		VALUES (NEW.listing_id, OLD.listing_price, NEW.listing_price);
	END IF;
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_listings_price_history ON listings;
CREATE TRIGGER trg_listings_price_history
AFTER UPDATE OF listing_price ON listings
FOR EACH ROW
EXECUTE FUNCTION log_listing_price_change();

CREATE OR REPLACE VIEW vw_farmer_reputation AS
SELECT
	c.company_id,
	c.company_name,
	c.account_status,
	c.verification_status,
	COALESCE(rev.avg_rating, 4.9)::NUMERIC(4,2) AS avg_rating,
	COALESCE(rev.review_count, 0) AS review_count,
	COALESCE(ord.completed_orders, 0) AS completed_orders,
	COALESCE(comp.bad_complaint_count, 0) AS bad_complaint_count
FROM companies c
LEFT JOIN (
	SELECT o.company_id, ROUND(AVG(r.rating)::NUMERIC, 2) AS avg_rating, COUNT(*) AS review_count
	FROM order_reviews r
	JOIN orders o ON o.order_id = r.order_id
	GROUP BY o.company_id
) rev ON rev.company_id = c.company_id
LEFT JOIN (
	SELECT company_id, COUNT(*) AS completed_orders
	FROM orders
	WHERE order_status = 'selesai'
	GROUP BY company_id
) ord ON ord.company_id = c.company_id
LEFT JOIN (
	SELECT o.company_id, COUNT(*) AS bad_complaint_count
	FROM order_complaints oc
	JOIN orders o ON o.order_id = oc.order_id
	WHERE oc.admin_dismissed = FALSE
	  AND oc.farmer_resolution_status <> 'resolved'
	GROUP BY o.company_id
) comp ON comp.company_id = c.company_id
WHERE c.company_type = 'petani';

CREATE OR REPLACE VIEW vw_buyer_tempo_summary AS
SELECT
	u.user_id AS buyer_user_id,
	c.company_id,
	c.company_name,
	c.verification_status,
	c.tempo_limit,
	COALESCE(t.used_tempo, 0)::DECIMAL(15,2) AS used_tempo,
	GREATEST(0, c.tempo_limit - COALESCE(t.used_tempo, 0))::DECIMAL(15,2) AS remaining_tempo,
	COALESCE(t.unpaid_tempo_count, 0) AS unpaid_tempo_count,
	COALESCE(t.overdue_count, 0) AS overdue_count
FROM users u
JOIN companies c ON c.company_id = u.company_id
LEFT JOIN (
	SELECT
		buyer_id,
		SUM(total_amount) AS used_tempo,
		COUNT(*) AS unpaid_tempo_count,
		COUNT(*) FILTER (WHERE tempo_due_date < CURRENT_DATE) AS overdue_count
	FROM orders
	WHERE payment_method = 'tempo'
	  AND payment_status <> 'lunas'
	  AND order_status <> 'dibatalkan'
	GROUP BY buyer_id
) t ON t.buyer_id = u.user_id
WHERE u.user_role = 'pembeli';

CREATE OR REPLACE VIEW vw_active_catalog AS
SELECT
	l.listing_id,
	l.company_id,
	c.company_name AS farmer_name,
	c.city,
	c.distance_km,
	l.product_name,
	l.product_category,
	l.sub_category,
	l.product_unit,
	l.stock_qty,
	l.stock_reserved,
	l.stock_available,
	l.listing_price,
	l.listing_min_order,
	l.listing_status,
	l.harvest_date
FROM listings l
JOIN companies c ON c.company_id = l.company_id
WHERE l.listing_active = TRUE
  AND l.moderation_status = 'active'
  AND c.account_status <> 'diblokir'
  AND c.verification_status = 'verified';

COMMIT;
