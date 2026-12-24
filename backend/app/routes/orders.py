from datetime import date
import json
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException

from ..db import get_db
from ..schemas import (
    ComplaintResolveRequest,
    ComplaintSubmitRequest,
    CompleteHandoverRequest,
    OrderStatusUpdateRequest,
    PaymentProofRequest,
    ReviewSubmitRequest,
)
from ..services.notification_service import dispatch_outbound_notification
from ..services.order_logic import (
    FARMER_STATUS_TRANSITIONS,
    complete_order,
    recompute_company_moderation,
    record_order_income_if_needed,
    record_successful_payment,
    release_order_reservation,
)
from ..services.security import require_buyer, require_farmer
from ..services.state_builder import build_app_state

router = APIRouter(prefix="/api/orders", tags=["orders"])


def _apply_farmer_complaint_stock_adjustment(
    conn,
    order_id: str,
    item_name: str,
    affected_qty: float,
    stock_adjustment: str,
) -> float:
    if stock_adjustment == "none" or affected_qty <= 0:
        return 0.0

    item_row = conn.execute(
        """
        SELECT oi.listing_id, oi.item_qty, l.stock_qty, l.stock_reserved
        FROM order_items oi
        JOIN listings l ON l.listing_id = oi.listing_id
        WHERE oi.order_id = %s
        ORDER BY CASE WHEN LOWER(oi.product_name) = LOWER(%s) THEN 0 ELSE 1 END, oi.order_item_id ASC
        LIMIT 1
        FOR UPDATE OF l
        """,
        (order_id, item_name),
    ).fetchone()
    if not item_row:
        return 0.0

    qty = min(float(affected_qty), float(item_row["item_qty"]))
    if stock_adjustment == "restore":
        conn.execute(
            "UPDATE listings SET stock_qty = stock_qty + %s WHERE listing_id = %s",
            (qty, item_row["listing_id"]),
        )
        conn.execute(
            """
            INSERT INTO stock_movements (listing_id, movement_type, movement_qty, movement_note)
            VALUES (%s, 'masuk', %s, %s)
            """,
            (item_row["listing_id"], qty, f"Pengembalian stok komplain {order_id}"),
        )
        return qty

    if stock_adjustment == "deduct_replacement":
        avail = max(0.0, float(item_row["stock_qty"]) - float(item_row["stock_reserved"]))
        deduct = min(avail, qty)
        if deduct > 0:
            conn.execute(
                "UPDATE listings SET stock_qty = GREATEST(stock_reserved, stock_qty - %s) WHERE listing_id = %s",
                (deduct, item_row["listing_id"]),
            )
            conn.execute(
                """
                INSERT INTO stock_movements (listing_id, movement_type, movement_qty, movement_note)
                VALUES (%s, 'penyesuaian', %s, %s)
                """,
                (item_row["listing_id"], deduct, f"Stok pengganti komplain {order_id}"),
            )
        return deduct
    return 0.0


@router.patch("/{order_id}/status")
def update_order_status(
    order_id: str,
    payload: OrderStatusUpdateRequest,
    current_user=Depends(require_farmer),
    conn=Depends(get_db),
):
    with conn.transaction():
        ord_row = conn.execute(
            """
            SELECT o.*, fc.company_name AS farmer_name
            FROM orders o
            JOIN companies fc ON fc.company_id = o.company_id
            WHERE o.order_id = %s
            FOR UPDATE OF o
            """,
            (order_id,),
        ).fetchone()
        if not ord_row:
            raise HTTPException(status_code=404, detail="Pesanan tidak ditemukan.")
        if ord_row["company_id"] != current_user["company_id"]:
            raise HTTPException(status_code=403, detail="Anda tidak memiliki izin mengubah pesanan kebun lain.")

        current_status = ord_row["order_status"]
        allowed_next = FARMER_STATUS_TRANSITIONS.get(current_status, set())
        if payload.status not in allowed_next:
            raise HTTPException(
                status_code=400,
                detail=f"Status pesanan tidak dapat diubah dari '{current_status}' ke '{payload.status}'.",
            )

        if (
            payload.status == "selesai"
            and current_status == "dikirim"
            and (not ord_row.get("delivery_proof_url") or not ord_row.get("received_by_name"))
        ):
            raise HTTPException(
                status_code=400,
                detail="Wajib unggah bukti serah terima & nama penerima melalui tombol Selesaikan & Bukti Serah Terima.",
            )

        rejection_reason = None
        if payload.status == "dibatalkan":
            rejection_reason = (payload.rejection_reason or "").strip() or "Dibatalkan oleh petani."

        conn.execute(
            """
            UPDATE orders
            SET order_status = %s,
                rejection_reason = COALESCE(%s, rejection_reason),
                tracking_note = COALESCE(%s, tracking_note)
            WHERE order_id = %s
            """,
            (
                payload.status,
                rejection_reason,
                payload.tracking_note.strip() if payload.tracking_note else None,
                order_id,
            ),
        )

        if payload.status == "dibatalkan":
            release_order_reservation(conn, order_id)
        elif payload.status == "selesai":
            complete_order(conn, order_id)

    return build_app_state(conn, current_user)


@router.post("/{order_id}/complete-handover")
def complete_order_handover(
    order_id: str,
    payload: CompleteHandoverRequest,
    current_user=Depends(require_farmer),
    conn=Depends(get_db),
):
    with conn.transaction():
        ord_row = conn.execute(
            """
            SELECT o.*, fc.company_name AS farmer_name
            FROM orders o
            JOIN companies fc ON fc.company_id = o.company_id
            WHERE o.order_id = %s
            FOR UPDATE OF o
            """,
            (order_id,),
        ).fetchone()
        if not ord_row:
            raise HTTPException(status_code=404, detail="Pesanan tidak ditemukan.")
        if ord_row["company_id"] != current_user["company_id"]:
            raise HTTPException(status_code=403, detail="Anda tidak memiliki izin menyelesaikan pesanan kebun lain.")
        if ord_row["order_status"] not in ("dikonfirmasi", "dikemas", "dikirim"):
            raise HTTPException(status_code=400, detail="Status pesanan tidak valid untuk serah terima.")

        note_text = payload.delivery_proof_note.strip()
        tracking = f"Diterima oleh {payload.received_by_name.strip()}" + (f" · {note_text}" if note_text else "")

        conn.execute(
            """
            UPDATE orders
            SET order_status = 'selesai',
                received_by_name = %s,
                delivery_proof_url = %s,
                delivery_proof_note = %s,
                delivered_confirmed_at = NOW(),
                tracking_note = %s
            WHERE order_id = %s
            """,
            (
                payload.received_by_name.strip(),
                payload.delivery_proof_url,
                note_text,
                tracking,
                order_id,
            ),
        )
        complete_order(conn, order_id)

    return build_app_state(conn, current_user)


@router.post("/{order_id}/payment-proof")
def upload_payment_proof(
    order_id: str,
    payload: PaymentProofRequest,
    current_user=Depends(require_buyer),
    conn=Depends(get_db),
):
    with conn.transaction():
        ord_row = conn.execute(
            "SELECT * FROM orders WHERE order_id = %s FOR UPDATE",
            (order_id,),
        ).fetchone()
        if not ord_row:
            raise HTTPException(status_code=404, detail="Pesanan tidak ditemukan.")
        if ord_row["buyer_id"] != current_user["user_id"]:
            raise HTTPException(status_code=403, detail="Anda tidak berhak mengunggah bukti untuk pesanan akun lain.")
        if ord_row["order_status"] == "dibatalkan":
            raise HTTPException(status_code=400, detail="Pesanan dibatalkan tidak dapat diunggah bukti pembayaran.")

        conn.execute(
            """
            UPDATE orders
            SET payment_proof_url = %s,
                payment_proof_note = %s,
                payment_proof_uploaded_at = NOW()
            WHERE order_id = %s
            """,
            (payload.proof_url, payload.note.strip(), order_id),
        )
    return build_app_state(conn, current_user)


@router.post("/{order_id}/mark-paid")
def mark_order_paid(
    order_id: str,
    current_user=Depends(require_farmer),
    conn=Depends(get_db),
):
    with conn.transaction():
        ord_row = conn.execute(
            "SELECT * FROM orders WHERE order_id = %s FOR UPDATE",
            (order_id,),
        ).fetchone()
        if not ord_row:
            raise HTTPException(status_code=404, detail="Pesanan tidak ditemukan.")
        if ord_row["company_id"] != current_user["company_id"]:
            raise HTTPException(status_code=403, detail="Anda tidak berhak menandai lunas pesanan kebun lain.")
        if ord_row["order_status"] == "dibatalkan":
            raise HTTPException(status_code=400, detail="Pesanan dibatalkan tidak bisa ditandai lunas.")

        if ord_row["payment_status"] != "lunas":
            record_successful_payment(conn, ord_row)
        record_order_income_if_needed(conn, order_id)

    return build_app_state(conn, current_user)


@router.post("/{order_id}/review")
def submit_review(
    order_id: str,
    payload: ReviewSubmitRequest,
    current_user=Depends(require_buyer),
    conn=Depends(get_db),
):
    with conn.transaction():
        ord_row = conn.execute("SELECT * FROM orders WHERE order_id = %s", (order_id,)).fetchone()
        if not ord_row:
            raise HTTPException(status_code=404, detail="Pesanan tidak ditemukan.")
        if ord_row["buyer_id"] != current_user["user_id"]:
            raise HTTPException(status_code=403, detail="Anda hanya dapat mengulas pesanan milik akun Anda.")
        if ord_row["order_status"] == "dibatalkan":
            raise HTTPException(status_code=400, detail="Pesanan yang dibatalkan tidak dapat diulas.")

        conn.execute(
            """
            INSERT INTO order_reviews (
                order_id, rating, tags, comment, verified_items, verified_freshness, submitted_at
            )
            VALUES (%s, %s, %s::jsonb, %s, %s, %s, %s)
            ON CONFLICT (order_id)
            DO UPDATE SET rating = EXCLUDED.rating,
                          tags = EXCLUDED.tags,
                          comment = EXCLUDED.comment,
                          verified_items = EXCLUDED.verified_items,
                          verified_freshness = EXCLUDED.verified_freshness,
                          submitted_at = EXCLUDED.submitted_at
            """,
            (
                order_id,
                payload.rating,
                json.dumps(payload.tags),
                payload.comment.strip(),
                payload.verified_items,
                payload.verified_freshness,
                date.today(),
            ),
        )

        if payload.received_by_name or payload.delivery_proof_url:
            conn.execute(
                """
                UPDATE orders
                SET received_by_name = COALESCE(%s, received_by_name),
                    delivery_proof_url = COALESCE(%s, delivery_proof_url),
                    delivery_proof_note = COALESCE(%s, delivery_proof_note),
                    delivered_confirmed_at = COALESCE(delivered_confirmed_at, NOW())
                WHERE order_id = %s
                """,
                (
                    payload.received_by_name.strip() if payload.received_by_name else None,
                    payload.delivery_proof_url,
                    payload.delivery_proof_note.strip() if payload.delivery_proof_note else None,
                    order_id,
                ),
            )

    return build_app_state(conn, current_user)


@router.post("/{order_id}/complaint")
def submit_complaint(
    order_id: str,
    payload: ComplaintSubmitRequest,
    background_tasks: BackgroundTasks,
    current_user=Depends(require_buyer),
    conn=Depends(get_db),
):
    with conn.transaction():
        ord_row = conn.execute(
            """
            SELECT o.*, fc.company_name AS farmer_name, fc.company_phone AS farmer_phone
            FROM orders o
            JOIN companies fc ON fc.company_id = o.company_id
            WHERE o.order_id = %s
            FOR UPDATE OF o
            """,
            (order_id,),
        ).fetchone()
        if not ord_row:
            raise HTTPException(status_code=404, detail="Pesanan tidak ditemukan.")
        if ord_row["buyer_id"] != current_user["user_id"]:
            raise HTTPException(status_code=403, detail="Anda hanya dapat mengomplain pesanan milik akun Anda.")
        if ord_row["order_status"] not in ("dikirim", "selesai", "komplain"):
            raise HTTPException(status_code=400, detail="Komplain hanya dapat diajukan untuk pesanan yang sudah dikirim atau selesai.")

        farmer_phone = ord_row.get("farmer_phone") or ""
        farmer_name = ord_row["farmer_name"]

        conn.execute(
            """
            INSERT INTO order_complaints (
                order_id, item_name, affected_qty, category, photo_url,
                resolution_request, description, submitted_at, farmer_resolution_status, admin_dismissed
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'pending', FALSE)
            ON CONFLICT (order_id)
            DO UPDATE SET item_name = EXCLUDED.item_name,
                          affected_qty = EXCLUDED.affected_qty,
                          category = EXCLUDED.category,
                          photo_url = EXCLUDED.photo_url,
                          resolution_request = EXCLUDED.resolution_request,
                          description = EXCLUDED.description,
                          submitted_at = EXCLUDED.submitted_at,
                          farmer_resolution_status = 'pending',
                          admin_dismissed = FALSE,
                          admin_decision = NULL,
                          admin_note = NULL,
                          resolved_by_admin_at = NULL
            """,
            (
                order_id,
                payload.item_name.strip(),
                payload.affected_qty,
                payload.category.strip(),
                payload.photo.strip(),
                payload.resolution,
                payload.description.strip(),
                date.today(),
            ),
        )

        conn.execute(
            "UPDATE orders SET order_status = 'komplain' WHERE order_id = %s",
            (order_id,),
        )
        recompute_company_moderation(conn, ord_row["company_id"])

    background_tasks.add_task(
        dispatch_outbound_notification,
        "order_complaint",
        f"Komplain Baru Pesanan {order_id}",
        f"Komplain baru pada pesanan {order_id} ({farmer_name}): {payload.category} - {payload.item_name} ({payload.affected_qty:g} {payload.unit or 'unit'}).",
        farmer_phone,
        "",
        {"orderId": order_id, "category": payload.category},
    )

    return build_app_state(conn, current_user)


@router.post("/{order_id}/complaint/resolve")
def resolve_complaint(
    order_id: str,
    payload: ComplaintResolveRequest,
    current_user=Depends(require_farmer),
    conn=Depends(get_db),
):
    with conn.transaction():
        ord_row = conn.execute(
            """
            SELECT o.*, oc.item_name, oc.affected_qty
            FROM orders o
            JOIN order_complaints oc ON oc.order_id = o.order_id
            WHERE o.order_id = %s
            FOR UPDATE OF o
            """,
            (order_id,),
        ).fetchone()
        if not ord_row:
            raise HTTPException(status_code=404, detail="Pesanan atau komplain tidak ditemukan.")
        if ord_row["company_id"] != current_user["company_id"]:
            raise HTTPException(status_code=403, detail="Anda tidak berhak menanggapi komplain pesanan kebun lain.")

        adjusted_qty = _apply_farmer_complaint_stock_adjustment(
            conn,
            order_id,
            ord_row["item_name"],
            float(ord_row["affected_qty"]),
            payload.stock_adjustment,
        )

        conn.execute(
            """
            UPDATE order_complaints
            SET farmer_resolution_status = %s,
                farmer_response_note = %s,
                refund_amount = %s,
                resolved_at = %s,
                stock_adjustment_type = %s,
                stock_adjustment_qty = %s
            WHERE order_id = %s
            """,
            (
                payload.resolution_status,
                payload.response_note.strip(),
                payload.refund_amount,
                date.today(),
                payload.stock_adjustment,
                adjusted_qty,
                order_id,
            ),
        )

        next_status = "dikirim" if payload.resolution_status == "replacement_sent" else "selesai"
        conn.execute(
            "UPDATE orders SET order_status = %s, tracking_note = %s WHERE order_id = %s",
            (next_status, payload.response_note.strip(), order_id),
        )
        if next_status == "selesai":
            complete_order(
                conn,
                order_id,
                settle_payment=(payload.resolution_status != "refund_approved"),
            )

    return build_app_state(conn, current_user)
