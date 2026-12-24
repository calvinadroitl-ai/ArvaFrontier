from contextlib import contextmanager
from typing import Iterator
import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import settings

_pool: ConnectionPool | None = None


def get_pool() -> ConnectionPool:
    global _pool
    if _pool is None:
        if settings.database_url:
            conninfo = settings.database_url
        else:
            conninfo = (
                f"host={settings.pghost} "
                f"port={settings.pgport} "
                f"dbname={settings.pgdatabase} "
                f"user={settings.pguser} "
                f"password={settings.pgpassword}"
            )
        _pool = ConnectionPool(
            conninfo=conninfo,
            min_size=1,
            max_size=10,
            open=True,
            kwargs={"row_factory": dict_row},
        )
    return _pool


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


def ensure_schema_extensions() -> None:
    statements = [
        """
        ALTER TABLE companies
        ADD COLUMN IF NOT EXISTS verification_data JSONB NOT NULL DEFAULT '{}'::jsonb
        """,
        """
        CREATE UNIQUE INDEX IF NOT EXISTS unq_companies_farmer_nik
        ON companies ((verification_data->>'nik'))
        WHERE company_type = 'petani' AND COALESCE(verification_data->>'nik', '') <> ''
        """,
        """
        CREATE INDEX IF NOT EXISTS idx_companies_verif_data
        ON companies USING GIN (verification_data)
        """,
        "CREATE SEQUENCE IF NOT EXISTS seq_price_hist START 100",
        """
        CREATE TABLE IF NOT EXISTS listing_price_history(
            price_hist_id   CHAR(10)        PRIMARY KEY DEFAULT ('PRC-' || LPAD(nextval('seq_price_hist')::TEXT, 6, '0')),
            listing_id      CHAR(10)        NOT NULL,
            old_price       DECIMAL(15,2)   NOT NULL CHECK (old_price > 0),
            new_price       DECIMAL(15,2)   NOT NULL CHECK (new_price > 0),
            changed_at      TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
            CONSTRAINT chk_price_hist_id CHECK (price_hist_id ~ '^PRC-[0-9]{6}$'),
            CONSTRAINT fk_price_hist_listing FOREIGN KEY (listing_id) REFERENCES listings (listing_id) ON UPDATE CASCADE ON DELETE CASCADE
        )
        """,
        """
        CREATE INDEX IF NOT EXISTS idx_price_hist_listing
        ON listing_price_history (listing_id, changed_at DESC)
        """,
        """
        CREATE OR REPLACE FUNCTION log_listing_price_change()
        RETURNS TRIGGER AS $$
        BEGIN
            IF NEW.listing_price IS DISTINCT FROM OLD.listing_price THEN
                INSERT INTO listing_price_history (listing_id, old_price, new_price)
                VALUES (NEW.listing_id, OLD.listing_price, NEW.listing_price);
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """,
        "DROP TRIGGER IF EXISTS trg_listings_price_history ON listings",
        """
        CREATE TRIGGER trg_listings_price_history
        AFTER UPDATE OF listing_price ON listings
        FOR EACH ROW
        EXECUTE FUNCTION log_listing_price_change()
        """,
        """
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
        WHERE c.company_type = 'petani'
        """,
        """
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
        WHERE u.user_role = 'pembeli'
        """,
        """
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
          AND c.verification_status = 'verified'
        """,
    ]
    try:
        pool = get_pool()
        with pool.connection() as conn:
            for stmt in statements:
                conn.execute(stmt)
            conn.commit()
    except psycopg.Error:
        pass


@contextmanager
def db_transaction() -> Iterator[psycopg.Connection]:
    pool = get_pool()
    with pool.connection() as conn:
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise


def get_db() -> Iterator[psycopg.Connection]:
    with db_transaction() as conn:
        yield conn
