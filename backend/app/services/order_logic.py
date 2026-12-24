"""Logika bisnis pesanan untuk skema ramping 12 tabel Kebun Harmoni.

Menangani seluruh transaksi atomik di dalam satu transaksi database:
  * penyimpanan item pesanan + reservasi stok pada tabel listings
  * pelepasan reservasi stok saat pesanan dibatalkan
  * pemotongan stok fisik + pencatatan stock_movements saat pesanan selesai (idempoten)
  * pelunasan pembayaran (payment_status & payment_paid_at di orders) + pemasukan kas
  * moderasi reputasi kebun (peringatan 2 komplain, blokir otomatis 3 komplain)
"""
from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Iterable

from fastapi import HTTPException

WARNING_COMPLAINT_THRESHOLD = 2
BAN_COMPLAINT_THRESHOLD = 3

FARMER_STATUS_TRANSITIONS: dict[str, set[str]] = {
    "menunggu": {"dikonfirmasi", "dibatalkan"},
    "baru": {"dikonfirmasi", "dibatalkan"},
    "dikonfirmasi": {"dikemas", "dibatalkan"},
    "dikemas": {"dikirim", "dibatalkan"},
    "dikirim": {"selesai"},
}


def money(value: Any) -> Decimal:
    return Decimal(str(value or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def qty_dec(value: Any) -> Decimal:
    return Decimal(str(value or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def insert_order_items(conn, order_id: str, items: Iterable[dict[str, Any]]) -> None:
    """Simpan item pesanan (snapshot nama & harga) dan reservasi stok pada listings.

    Baris listings yang terkait sudah harus dikunci (FOR UPDATE) oleh pemanggil.
    """
    for item in items:
        qty = qty_dec(item["qty"])
        if item.get("auto_deduct_stock", True):
            reserved = conn.execute(
                """
                UPDATE listings
                SET stock_reserved = stock_reserved + %s
                WHERE listing_id = %s
                  AND (stock_qty - stock_reserved) >= %s
                RETURNING listing_id
                """,
                (qty, item["listing_id"], qty),
            ).fetchone()
            if not reserved:
                raise HTTPException(
                    status_code=400,
                    detail=f"Stok tersedia tidak mencukupi untuk {item['product_name']}.",
                )
        conn.execute(
            """
            INSERT INTO order_items (order_id, listing_id, product_name, item_qty, item_price)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (
                order_id,
                item["listing_id"],
                item["product_name"],
                qty,
                money(item["listing_price"]),
            ),
        )


def _order_stock_already_deducted(conn, order_id: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM stock_movements WHERE order_id = %s AND movement_type = 'keluar' LIMIT 1",
        (order_id,),
    ).fetchone()
    return row is not None


def _order_item_listing_rows(conn, order_id: str) -> list[dict[str, Any]]:
    return conn.execute(
        """
        SELECT oi.listing_id, oi.item_qty, l.auto_deduct_stock
        FROM order_items oi
        JOIN listings l ON l.listing_id = oi.listing_id
        WHERE oi.order_id = %s
        ORDER BY oi.listing_id ASC
        FOR UPDATE OF l
        """,
        (order_id,),
    ).fetchall()


def release_order_reservation(conn, order_id: str) -> None:
    """Lepaskan stok terpesan saat pesanan dibatalkan."""
    if _order_stock_already_deducted(conn, order_id):
        return
    for row in _order_item_listing_rows(conn, order_id):
        if not row["auto_deduct_stock"]:
            continue
        conn.execute(
            "UPDATE listings SET stock_reserved = GREATEST(0, stock_reserved - %s) WHERE listing_id = %s",
            (row["item_qty"], row["listing_id"]),
        )


def finalize_order_stock(conn, order_id: str) -> None:
    """Potong stok fisik & lepas reservasi satu kali saja per pesanan (idempoten)."""
    if _order_stock_already_deducted(conn, order_id):
        return
    for row in _order_item_listing_rows(conn, order_id):
        if not row["auto_deduct_stock"]:
            continue
        qty = row["item_qty"]
        conn.execute(
            """
            UPDATE listings
            SET stock_reserved = GREATEST(0, stock_reserved - %s),
                stock_qty = GREATEST(GREATEST(0, stock_reserved - %s), stock_qty - %s)
            WHERE listing_id = %s
            """,
            (qty, qty, qty, row["listing_id"]),
        )
        conn.execute(
            """
            INSERT INTO stock_movements (listing_id, order_id, movement_type, movement_qty, movement_note)
            VALUES (%s, %s, 'keluar', %s, %s)
            """,
            (row["listing_id"], order_id, qty, f"Penjualan pesanan selesai {order_id}"),
        )


def record_successful_payment(conn, order_row: dict[str, Any]) -> None:
    """Tandai pesanan lunas dan catat waktu pelunasan pada tabel orders."""
    conn.execute(
        """
        UPDATE orders
        SET payment_status = 'lunas',
            payment_paid_at = COALESCE(payment_paid_at, NOW())
        WHERE order_id = %s
        """,
        (order_row["order_id"],),
    )


def record_order_income_if_needed(conn, order_id: str) -> None:
    order_row = conn.execute("SELECT * FROM orders WHERE order_id = %s", (order_id,)).fetchone()
    if not order_row or order_row["finance_recorded"] or order_row["payment_status"] != "lunas":
        return
    if order_row["order_status"] != "selesai":
        return

    buyer_row = conn.execute(
        """
        SELECT COALESCE(c.company_name, u.user_name) AS buyer_name
        FROM users u
        LEFT JOIN companies c ON c.company_id = u.company_id
        WHERE u.user_id = %s
        """,
        (order_row["buyer_id"],),
    ).fetchone()
    buyer_name = buyer_row["buyer_name"] if buyer_row else "Pembeli Bisnis"

    conn.execute(
        """
        INSERT INTO transactions (company_id, tx_type, tx_category, tx_amount, tx_date, linked_ref, tx_note, is_auto_from_order)
        VALUES (%s, 'income', 'Penjualan Pesanan', %s, CURRENT_DATE, %s, %s, TRUE)
        """,
        (
            order_row["company_id"],
            money(order_row["total_amount"]),
            order_row["order_id"],
            f"Pembayaran otomatis pesanan selesai dari {buyer_name}",
        ),
    )
    conn.execute("UPDATE orders SET finance_recorded = TRUE WHERE order_id = %s", (order_row["order_id"],))


def complete_order(conn, order_id: str, settle_payment: bool = True) -> None:
    """Jalankan efek pesanan selesai: potong stok, lunasi COD, catat pemasukan."""
    finalize_order_stock(conn, order_id)
    if not settle_payment:
        return
    order_row = conn.execute("SELECT * FROM orders WHERE order_id = %s", (order_id,)).fetchone()
    if order_row and order_row["payment_method"] == "cod" and order_row["payment_status"] != "lunas":
        record_successful_payment(conn, order_row)
    record_order_income_if_needed(conn, order_id)


def count_active_complaints(conn, company_id: str) -> int:
    row = conn.execute(
        """
        SELECT COUNT(*) AS cnt
        FROM order_complaints oc
        JOIN orders o ON o.order_id = oc.order_id
        WHERE o.company_id = %s AND oc.admin_dismissed = FALSE
        """,
        (company_id,),
    ).fetchone()
    return int(row["cnt"] or 0)


def recompute_company_moderation(conn, company_id: str) -> str:
    """Sinkronkan status akun kebun dengan jumlah komplain aktif."""
    comp = conn.execute(
        "SELECT company_name, account_status FROM companies WHERE company_id = %s FOR UPDATE",
        (company_id,),
    ).fetchone()
    if not comp:
        return "aktif"

    cnt = count_active_complaints(conn, company_id)
    prev = comp["account_status"]

    if cnt >= BAN_COMPLAINT_THRESHOLD:
        if prev != "diblokir":
            reason = (
                f"Terblokir otomatis / blacklist: menerima {cnt} komplain buruk & indikasi penipuan dari pembeli."
            )
            conn.execute(
                """
                UPDATE companies
                SET account_status = 'diblokir', ban_reason = %s, banned_at = NOW()
                WHERE company_id = %s
                """,
                (reason, company_id),
            )
        return "diblokir"

    if prev == "diblokir":
        return "diblokir"

    next_status = "peringatan" if cnt >= WARNING_COMPLAINT_THRESHOLD else "aktif"
    if next_status != prev:
        conn.execute(
            "UPDATE companies SET account_status = %s WHERE company_id = %s",
            (next_status, company_id),
        )
    return next_status
