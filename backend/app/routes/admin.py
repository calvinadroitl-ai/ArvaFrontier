from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request

from ..db import get_db
from ..schemas import (
    AdminDisputeDecisionRequest,
    AdminFarmerBanRequest,
    AdminFarmerModerationNoteRequest,
    AdminPartnerVerifyRequest,
    AdminProductModerationRequest,
    AdminTempoUpdateRequest,
)
from ..services.notification_service import dispatch_outbound_notification
from ..services.order_logic import (
    complete_order,
    count_active_complaints,
    recompute_company_moderation,
)
from ..services.security import get_client_ip, record_admin_audit_log, require_admin
from ..services.state_builder import build_app_state

router = APIRouter(prefix="/api/admin", tags=["admin"])


def _apply_complaint_stock_adjustment(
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
            (
                item_row["listing_id"],
                qty,
                f"Pengembalian stok komplain {order_id} (keputusan Admin)",
            ),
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
                (
                    item_row["listing_id"],
                    deduct,
                    f"Potong stok pengganti komplain {order_id} (keputusan Admin)",
                ),
            )
        return deduct
    return 0.0


@router.post("/farmers/{company_id}/ban")
def admin_ban_farmer(
    company_id: str,
    payload: AdminFarmerBanRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    current_admin=Depends(require_admin),
    conn=Depends(get_db),
):
    reason = payload.reason.strip()
    with conn.transaction():
        comp = conn.execute(
            "SELECT company_id, company_name, account_status, company_phone FROM companies WHERE company_id = %s AND company_type = 'petani' FOR UPDATE",
            (company_id,),
        ).fetchone()
        if not comp:
            raise HTTPException(status_code=404, detail="Kebun petani tidak ditemukan.")

        before_val = {"accountStatus": comp["account_status"]}
        conn.execute(
            """
            UPDATE companies
            SET account_status = 'diblokir',
                ban_reason = %s,
                banned_at = NOW()
            WHERE company_id = %s
            """,
            (reason, company_id),
        )

        record_admin_audit_log(
            conn,
            current_admin,
            "FARMER_BAN",
            "company",
            company_id,
            f"Admin memblokir kebun {comp['company_name']}: {reason}",
            before_value=before_val,
            after_value={"accountStatus": "diblokir", "banReason": reason},
            ip_address=get_client_ip(request),
        )

    background_tasks.add_task(
        dispatch_outbound_notification,
        "admin_farmer_ban",
        f"Pemberitahuan Moderasi: {comp['company_name']}",
        f"Akun kebun {comp['company_name']} diblokir oleh Admin. Alasan: {reason}",
        comp.get("company_phone") or "",
        "",
        {"companyId": company_id},
    )

    return build_app_state(conn, current_admin)


@router.post("/farmers/{company_id}/unban")
def admin_unban_farmer(
    company_id: str,
    payload: AdminFarmerModerationNoteRequest,
    request: Request,
    current_admin=Depends(require_admin),
    conn=Depends(get_db),
):
    with conn.transaction():
        comp = conn.execute(
            "SELECT company_id, company_name, account_status FROM companies WHERE company_id = %s AND company_type = 'petani' FOR UPDATE",
            (company_id,),
        ).fetchone()
        if not comp:
            raise HTTPException(status_code=404, detail="Kebun petani tidak ditemukan.")

        active_complaints = count_active_complaints(conn, company_id)
        next_status = "peringatan" if active_complaints >= 2 else "aktif"
        before_val = {"accountStatus": comp["account_status"], "badComplaintCount": active_complaints}

        conn.execute(
            """
            UPDATE companies
            SET account_status = %s,
                ban_reason = NULL,
                banned_at = NULL
            WHERE company_id = %s
            """,
            (next_status, company_id),
        )

        record_admin_audit_log(
            conn,
            current_admin,
            "FARMER_UNBAN",
            "company",
            company_id,
            f"Admin membuka blokir kebun {comp['company_name']}. {payload.note.strip()}".strip(),
            before_value=before_val,
            after_value={"accountStatus": next_status, "badComplaintCount": active_complaints},
            ip_address=get_client_ip(request),
        )

    return build_app_state(conn, current_admin)


@router.post("/farmers/{company_id}/reset-complaints")
def admin_reset_farmer_complaints(
    company_id: str,
    payload: AdminFarmerModerationNoteRequest,
    request: Request,
    current_admin=Depends(require_admin),
    conn=Depends(get_db),
):
    with conn.transaction():
        comp = conn.execute(
            "SELECT company_id, company_name, account_status FROM companies WHERE company_id = %s AND company_type = 'petani' FOR UPDATE",
            (company_id,),
        ).fetchone()
        if not comp:
            raise HTTPException(status_code=404, detail="Kebun petani tidak ditemukan.")

        prev_complaints = count_active_complaints(conn, company_id)
        before_val = {"accountStatus": comp["account_status"], "badComplaintCount": prev_complaints}
        conn.execute(
            """
            UPDATE order_complaints oc
            SET admin_dismissed = TRUE,
                admin_note = COALESCE(NULLIF(oc.admin_note, ''), %s),
                resolved_by_admin_at = CURRENT_DATE
            FROM orders o
            WHERE oc.order_id = o.order_id
              AND o.company_id = %s
              AND oc.admin_dismissed = FALSE
            """,
            (payload.note.strip() or "Poin komplain di-reset oleh Admin.", company_id),
        )
        conn.execute(
            """
            UPDATE companies
            SET account_status = 'aktif',
                ban_reason = NULL,
                banned_at = NULL
            WHERE company_id = %s
            """,
            (company_id,),
        )

        record_admin_audit_log(
            conn,
            current_admin,
            "COMPLAINT_RESET",
            "company",
            company_id,
            f"Admin me-reset poin komplain {comp['company_name']} ke 0/3. {payload.note.strip()}".strip(),
            before_value=before_val,
            after_value={"accountStatus": "aktif", "badComplaintCount": 0},
            ip_address=get_client_ip(request),
        )

    return build_app_state(conn, current_admin)


@router.post("/orders/{order_id}/resolve-dispute")
def admin_resolve_dispute(
    order_id: str,
    payload: AdminDisputeDecisionRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    current_admin=Depends(require_admin),
    conn=Depends(get_db),
):
    with conn.transaction():
        ord_row = conn.execute(
            """
            SELECT o.*, oc.complaint_id, oc.item_name, oc.affected_qty, oc.farmer_resolution_status, oc.admin_decision,
                   fc.company_name AS farmer_name, fc.company_phone AS farmer_phone
            FROM orders o
            JOIN order_complaints oc ON oc.order_id = o.order_id
            JOIN companies fc ON fc.company_id = o.company_id
            WHERE o.order_id = %s
            FOR UPDATE OF o
            """,
            (order_id,),
        ).fetchone()
        if not ord_row:
            raise HTTPException(status_code=404, detail="Pesanan atau data komplain tidak ditemukan.")

        before_val = {
            "orderStatus": ord_row["order_status"],
            "farmerResolutionStatus": ord_row["farmer_resolution_status"],
            "adminDecision": ord_row["admin_decision"],
        }

        adjusted_qty = _apply_complaint_stock_adjustment(
            conn,
            order_id,
            ord_row["item_name"],
            float(ord_row["affected_qty"]),
            payload.stock_adjustment,
        )

        note = payload.note.strip()
        if payload.decision == "refund_buyer":
            refund_amt = payload.refund_amount if payload.refund_amount is not None else float(ord_row["total_amount"])
            conn.execute(
                """
                UPDATE order_complaints
                SET farmer_resolution_status = 'refund_approved',
                    refund_amount = %s,
                    admin_decision = 'refund_buyer',
                    admin_note = %s,
                    resolved_by_admin_at = CURRENT_DATE,
                    resolved_at = COALESCE(resolved_at, CURRENT_DATE),
                    stock_adjustment_type = %s,
                    stock_adjustment_qty = %s
                WHERE order_id = %s
                """,
                (refund_amt, note, payload.stock_adjustment, adjusted_qty, order_id),
            )
            conn.execute(
                "UPDATE orders SET order_status = 'selesai', tracking_note = %s WHERE order_id = %s",
                (f"Keputusan Admin: Refund Rp {int(refund_amt):,}. {note}".replace(",", "."), order_id),
            )
            complete_order(conn, order_id, settle_payment=False)
        elif payload.decision == "force_replace":
            conn.execute(
                """
                UPDATE order_complaints
                SET farmer_resolution_status = 'replacement_sent',
                    admin_decision = 'force_replace',
                    admin_note = %s,
                    resolved_by_admin_at = CURRENT_DATE,
                    resolved_at = COALESCE(resolved_at, CURRENT_DATE),
                    stock_adjustment_type = %s,
                    stock_adjustment_qty = %s
                WHERE order_id = %s
                """,
                (note, payload.stock_adjustment, adjusted_qty, order_id),
            )
            conn.execute(
                "UPDATE orders SET order_status = 'dikirim', tracking_note = %s WHERE order_id = %s",
                (f"Keputusan Admin: Wajib kirim ulang pengganti. {note}", order_id),
            )
        else:
            conn.execute(
                """
                UPDATE order_complaints
                SET farmer_resolution_status = 'resolved',
                    admin_decision = 'dismiss_complaint',
                    admin_note = %s,
                    admin_dismissed = TRUE,
                    resolved_by_admin_at = CURRENT_DATE,
                    resolved_at = COALESCE(resolved_at, CURRENT_DATE),
                    stock_adjustment_type = %s,
                    stock_adjustment_qty = %s
                WHERE order_id = %s
                """,
                (note, payload.stock_adjustment, adjusted_qty, order_id),
            )
            conn.execute(
                "UPDATE orders SET order_status = 'selesai', tracking_note = %s WHERE order_id = %s",
                (f"Keputusan Admin: Komplain ditolak, reputasi kebun dipulihkan. {note}", order_id),
            )
            complete_order(conn, order_id, settle_payment=True)
            recompute_company_moderation(conn, ord_row["company_id"])

        record_admin_audit_log(
            conn,
            current_admin,
            "DISPUTE_DECISION",
            "order",
            order_id,
            f"Admin memutus sengketa {order_id} -> {payload.decision} (stok: {payload.stock_adjustment} {adjusted_qty:g})",
            before_value=before_val,
            after_value={"decision": payload.decision, "stockAdjustment": payload.stock_adjustment, "qty": adjusted_qty},
            ip_address=get_client_ip(request),
        )

    background_tasks.add_task(
        dispatch_outbound_notification,
        "admin_dispute_decision",
        f"Putusan Sengketa {order_id}",
        f"Admin memutus sengketa {order_id} ({payload.decision}): {payload.note.strip()}",
        ord_row.get("farmer_phone") or "",
        "",
        {"orderId": order_id, "decision": payload.decision},
    )

    return build_app_state(conn, current_admin)


@router.post("/products/{listing_id}/moderation")
def admin_moderate_product(
    listing_id: str,
    payload: AdminProductModerationRequest,
    request: Request,
    current_admin=Depends(require_admin),
    conn=Depends(get_db),
):
    with conn.transaction():
        row = conn.execute(
            """
            SELECT listing_id, company_id, product_name AS name,
                   moderation_status, moderation_reason
            FROM listings
            WHERE listing_id = %s
            """,
            (listing_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Produk tidak ditemukan.")

        next_status = "taken_down" if payload.action == "takedown" else "active"
        reason = (payload.reason.strip() or "Audit mutu Admin") if next_status == "taken_down" else None
        before_val = {"moderationStatus": row["moderation_status"], "reason": row["moderation_reason"]}

        conn.execute(
            """
            UPDATE listings
            SET moderation_status = %s,
                moderation_reason = %s
            WHERE listing_id = %s
            """,
            (next_status, reason, listing_id),
        )

        record_admin_audit_log(
            conn,
            current_admin,
            "PRODUCT_TAKEDOWN" if next_status == "taken_down" else "PRODUCT_RESTORE",
            "listing",
            listing_id,
            f"Admin {'men-takedown' if next_status == 'taken_down' else 'memulihkan'} produk {row['name']}",
            before_value=before_val,
            after_value={"moderationStatus": next_status, "reason": reason},
            ip_address=get_client_ip(request),
        )

    return build_app_state(conn, current_admin)


@router.post("/partners/{company_id}/verify")
def admin_verify_partner(
    company_id: str,
    payload: AdminPartnerVerifyRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    current_admin=Depends(require_admin),
    conn=Depends(get_db),
):
    with conn.transaction():
        comp = conn.execute(
            "SELECT * FROM companies WHERE company_id = %s FOR UPDATE",
            (company_id,),
        ).fetchone()
        if not comp:
            raise HTTPException(status_code=404, detail="Mitra tidak ditemukan.")

        owner_u = conn.execute(
            "SELECT user_id, user_email FROM users WHERE company_id = %s ORDER BY user_id ASC LIMIT 1",
            (company_id,),
        ).fetchone()

        before_val = {"verificationStatus": comp["verification_status"], "note": comp.get("verification_note")}
        note = payload.note.strip() or (
            "Mitra terverifikasi oleh Admin platform."
            if payload.status == "verified"
            else ("Ditolak saat verifikasi Admin." if payload.status == "rejected" else "Dikembalikan ke antrean verifikasi.")
        )

        conn.execute(
            """
            UPDATE companies
            SET verification_status = %s,
                verification_note = %s
            WHERE company_id = %s
            """,
            (payload.status, note, company_id),
        )

        record_admin_audit_log(
            conn,
            current_admin,
            "PARTNER_VERIFICATION",
            "company",
            company_id,
            f"Admin mengubah verifikasi {comp['company_name']} -> {payload.status}",
            before_value=before_val,
            after_value={"verificationStatus": payload.status, "note": note},
            ip_address=get_client_ip(request),
        )

    background_tasks.add_task(
        dispatch_outbound_notification,
        "partner_verification",
        f"Status Verifikasi ArvaFrontier: {comp['company_name']}",
        f"Status verifikasi akun {comp['company_name']} kini: {payload.status.upper()}. Catatan Admin: {note}",
        comp.get("company_phone") or "",
        (owner_u or {}).get("user_email") or "",
        {"companyId": company_id, "status": payload.status},
    )

    return build_app_state(conn, current_admin)


@router.put("/buyers/{company_id}/tempo")
def admin_update_buyer_tempo(
    company_id: str,
    payload: AdminTempoUpdateRequest,
    request: Request,
    current_admin=Depends(require_admin),
    conn=Depends(get_db),
):
    if payload.tempo_enabled and payload.tempo_limit <= 0:
        raise HTTPException(
            status_code=400,
            detail="Plafon limit Tempo harus lebih dari Rp 0 saat fasilitas Tempo diaktifkan.",
        )

    effective_limit = float(payload.tempo_limit) if payload.tempo_enabled else 0.0

    with conn.transaction():
        comp = conn.execute(
            "SELECT * FROM companies WHERE company_id = %s AND company_type = 'perusahaan' FOR UPDATE",
            (company_id,),
        ).fetchone()
        if not comp:
            raise HTTPException(status_code=404, detail="Akun buyer B2B tidak ditemukan.")

        before_val = {
            "tempoEnabled": float(comp.get("tempo_limit") or 0) > 0,
            "tempoLimit": float(comp.get("tempo_limit") or 0),
        }
        conn.execute(
            """
            UPDATE companies
            SET tempo_limit = %s
            WHERE company_id = %s
            """,
            (effective_limit, company_id),
        )

        record_admin_audit_log(
            conn,
            current_admin,
            "BUYER_TEMPO_UPDATE",
            "company",
            company_id,
            f"Admin mengatur Tempo {comp['company_name']}: aktif={payload.tempo_enabled}, limit=Rp {int(effective_limit):,}".replace(",", "."),
            before_value=before_val,
            after_value={"tempoEnabled": payload.tempo_enabled, "tempoLimit": effective_limit, "note": payload.note},
            ip_address=get_client_ip(request),
        )

    return build_app_state(conn, current_admin)
