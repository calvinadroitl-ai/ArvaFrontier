from datetime import date
import math
from typing import Any
import psycopg

from app.services.farm_advisor import (
    build_dynamic_field_blocks,
    build_farm_weather_advisories,
    evaluate_product_freshness,
    evaluate_product_grade,
    get_distinct_storage_guides_for_products,
)
from app.services.notification_service import get_recent_deliveries
from app.services.security import sign_verification_data_urls
from app.services.weather_service import get_live_weather_safe

FREE_SHIPPING_THRESHOLD = 750000
WARNING_COMPLAINT_THRESHOLD = 2
BAN_COMPLAINT_THRESHOLD = 3
DEFAULT_TEMPO_DAYS = 14

UNIT_WEIGHT_KG: dict[str, float] = {
    "kg": 1.0,
    "ikat": 0.5,
    "peti": 15.0,
    "karung": 25.0,
}


def get_initials(name: str) -> str:
    parts = [p for p in (name or "").strip().split() if p]
    if not parts:
        return "KH"
    if len(parts) == 1:
        return parts[0][:2].upper()
    return (parts[0][0] + parts[1][0]).upper()


def calculate_order_weight_kg(items: list[dict[str, Any]]) -> float:
    total_kg = 0.0
    for item in items:
        qty = float(item.get("qty") or item.get("item_qty") or 0)
        unit = str(item.get("unit") or item.get("product_unit") or "kg").lower()
        total_kg += qty * UNIT_WEIGHT_KG.get(unit, 1.0)
    return round(total_kg, 2)


def calculate_shipping_fee(
    subtotal: float,
    distance_km: int,
    method: str,
    total_weight_kg: float = 0.0,
) -> int:
    if method == "pickup":
        return 0
    if subtotal >= FREE_SHIPPING_THRESHOLD:
        return 0
    if distance_km <= 20:
        base = 15000
    elif distance_km <= 40:
        base = 25000
    else:
        base = 35000

    weight_surcharge = 0
    if total_weight_kg > 25:
        extra_blocks = math.ceil((total_weight_kg - 25) / 25)
        weight_surcharge = min(35000, extra_blocks * 5000)
    return base + weight_surcharge


def get_tempo_usage_summary(conn: psycopg.Connection, buyer_user_id: str) -> dict[str, Any]:
    buyer_row = conn.execute(
        """
        SELECT u.user_id, u.company_id,
               COALESCE(c.tempo_limit, 0) AS tempo_limit,
               COALESCE(c.verification_status, 'pending') AS verification_status
        FROM users u
        LEFT JOIN companies c ON c.company_id = u.company_id
        WHERE u.user_id = %s
        """,
        (buyer_user_id,),
    ).fetchone()

    tempo_limit = float((buyer_row or {}).get("tempo_limit") or 0)
    tempo_enabled = tempo_limit > 0
    verification_status = str((buyer_row or {}).get("verification_status") or "pending")

    unpaid_rows = conn.execute(
        """
        SELECT o.order_id, o.total_amount, o.tempo_due_date, o.order_created_at,
               fc.company_name AS farmer_name
        FROM orders o
        JOIN companies fc ON fc.company_id = o.company_id
        WHERE o.buyer_id = %s
          AND o.payment_method = 'tempo'
          AND o.payment_status <> 'lunas'
          AND o.order_status <> 'dibatalkan'
        ORDER BY o.tempo_due_date ASC NULLS LAST, o.order_created_at ASC
        """,
        (buyer_user_id,),
    ).fetchall()

    today = date.today()
    used_amount = 0.0
    overdue_count = 0
    unpaid_orders = []
    for r in unpaid_rows:
        amt = float(r["total_amount"] or 0)
        used_amount += amt
        due = r.get("tempo_due_date")
        is_overdue = bool(due and due < today)
        if is_overdue:
            overdue_count += 1
        unpaid_orders.append(
            {
                "orderId": r["order_id"],
                "farmerName": r["farmer_name"],
                "amount": amt,
                "dueDate": due.isoformat() if due else None,
                "isOverdue": is_overdue,
            }
        )

    remaining_limit = max(0.0, tempo_limit - used_amount) if tempo_enabled else 0.0
    return {
        "tempoEnabled": tempo_enabled,
        "tempoLimit": tempo_limit,
        "usedAmount": used_amount,
        "remainingLimit": remaining_limit,
        "overdueCount": overdue_count,
        "isOverdue": overdue_count > 0,
        "unpaidOrders": unpaid_orders,
        "verificationStatus": verification_status,
    }


def _load_company_aggregates(conn: psycopg.Connection) -> dict[str, dict[str, Any]]:
    review_rows = conn.execute(
        """
        SELECT o.company_id,
               ROUND(AVG(r.rating)::numeric, 2) AS avg_rating,
               COUNT(*) AS review_count
        FROM order_reviews r
        JOIN orders o ON o.order_id = r.order_id
        GROUP BY o.company_id
        """
    ).fetchall()
    completed_rows = conn.execute(
        """
        SELECT company_id, COUNT(*) AS completed_orders
        FROM orders
        WHERE order_status = 'selesai'
        GROUP BY company_id
        """
    ).fetchall()
    complaint_rows = conn.execute(
        """
        SELECT o.company_id, COUNT(*) AS cnt
        FROM order_complaints oc
        JOIN orders o ON o.order_id = oc.order_id
        WHERE oc.admin_dismissed = FALSE
        GROUP BY o.company_id
        """
    ).fetchall()
    listing_rows = conn.execute(
        """
        SELECT company_id,
               BOOL_OR(listing_status = 'ready' AND stock_available > 0) AS has_ready,
               BOOL_OR(listing_status = 'preorder' AND stock_available > 0) AS has_preorder
        FROM listings
        WHERE listing_active = TRUE AND moderation_status = 'active'
        GROUP BY company_id
        """
    ).fetchall()

    agg: dict[str, dict[str, Any]] = {}
    for r in review_rows:
        entry = agg.setdefault(r["company_id"], {})
        entry["rating"] = float(r["avg_rating"])
        entry["reviewCount"] = int(r["review_count"])
    for r in completed_rows:
        entry = agg.setdefault(r["company_id"], {})
        entry["completedOrders"] = int(r["completed_orders"])
    for r in complaint_rows:
        entry = agg.setdefault(r["company_id"], {})
        entry["badComplaintCount"] = int(r["cnt"])
    for r in listing_rows:
        entry = agg.setdefault(r["company_id"], {})
        entry["hasReady"] = bool(r["has_ready"])
        entry["hasPreorder"] = bool(r["has_preorder"])
    return agg


def _map_order_rows(
    conn: psycopg.Connection,
    where_clause: str,
    params: tuple[Any, ...],
    grade_map: dict[str, dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    order_rows = conn.execute(
        f"""
        SELECT
            o.*,
            fc.company_name AS farmer_name,
            COALESCE(fc.company_phone, '') AS farmer_phone,
            COALESCE(fc.company_address, fc.city) AS farmer_location,
            COALESCE(bc.company_name, bu.user_name) AS buyer_name,
            COALESCE(bc.business_category, 'Buyer B2B') AS buyer_type,
            COALESCE(bc.company_phone, '') AS buyer_phone
        FROM orders o
        JOIN companies fc ON fc.company_id = o.company_id
        JOIN users bu ON bu.user_id = o.buyer_id
        LEFT JOIN companies bc ON bc.company_id = bu.company_id
        WHERE {where_clause}
        ORDER BY o.order_created_at DESC, o.order_id DESC
        """,
        params,
    ).fetchall()

    if not order_rows:
        return []

    order_ids = [o["order_id"] for o in order_rows]
    order_items_rows = conn.execute(
        """
        SELECT oi.order_item_id, oi.order_id, oi.listing_id, oi.product_name,
               oi.item_qty, oi.item_price,
               l.product_unit, l.photo_url
        FROM order_items oi
        JOIN listings l ON l.listing_id = oi.listing_id
        WHERE oi.order_id = ANY(%s)
        ORDER BY oi.order_item_id ASC
        """,
        (order_ids,),
    ).fetchall()

    gmap = grade_map or {}
    items_by_order: dict[str, list[dict[str, Any]]] = {}
    for oi in order_items_rows:
        lid = oi["listing_id"]
        items_by_order.setdefault(oi["order_id"], []).append(
            {
                "productId": lid,
                "productName": oi["product_name"],
                "grade": (gmap.get(lid) or {}).get("grade", "Grade A"),
                "qty": float(oi["item_qty"]),
                "unit": oi["product_unit"],
                "unitPrice": float(oi["item_price"]),
                "photo": oi["photo_url"],
            }
        )

    reviews_map = {
        r["order_id"]: {
            "rating": int(r["rating"]),
            "tags": r["tags"] or [],
            "comment": r["comment"],
            "verifiedItems": r["verified_items"],
            "verifiedFreshness": r["verified_freshness"],
            "submittedAt": r["submitted_at"].isoformat(),
        }
        for r in conn.execute(
            "SELECT * FROM order_reviews WHERE order_id = ANY(%s)",
            (order_ids,),
        ).fetchall()
    }

    complaints_map: dict[str, dict[str, Any]] = {}
    for c in conn.execute(
        "SELECT * FROM order_complaints WHERE order_id = ANY(%s)",
        (order_ids,),
    ).fetchall():
        ord_items = items_by_order.get(c["order_id"], [])
        matched_item = next(
            (it for it in ord_items if it["productName"].lower() == c["item_name"].lower()),
            ord_items[0] if ord_items else None,
        )
        unit_label = matched_item["unit"] if matched_item else "kg"
        complaints_map[c["order_id"]] = {
            "itemName": c["item_name"],
            "affectedQty": float(c["affected_qty"]),
            "unit": unit_label,
            "category": c["category"],
            "photo": c["photo_url"],
            "resolution": c["resolution_request"],
            "description": c["description"],
            "submittedAt": c["submitted_at"].isoformat(),
            "farmerResolutionStatus": c["farmer_resolution_status"],
            "farmerResponseNote": c["farmer_response_note"],
            "refundAmount": float(c["refund_amount"]) if c["refund_amount"] is not None else None,
            "resolvedAt": c["resolved_at"].isoformat() if c["resolved_at"] else None,
            "adminDecision": c.get("admin_decision"),
            "adminNote": c.get("admin_note"),
            "adminDismissed": bool(c.get("admin_dismissed")),
            "resolvedByAdminAt": c["resolved_by_admin_at"].isoformat() if c.get("resolved_by_admin_at") else None,
            "stockAdjustmentType": c.get("stock_adjustment_type"),
            "stockAdjustmentQty": float(c.get("stock_adjustment_qty") or 0),
        }

    result = []
    for o in order_rows:
        items = items_by_order.get(o["order_id"], [])
        est_weight = calculate_order_weight_kg(items)
        result.append(
            {
                "id": o["order_id"],
                "farmerId": o["company_id"],
                "farmerName": o["farmer_name"],
                "farmerPhone": o["farmer_phone"],
                "farmerLocation": o["farmer_location"],
                "buyerId": o["buyer_id"],
                "buyerName": o["buyer_name"],
                "buyerType": o["buyer_type"],
                "buyerPhone": o["buyer_phone"],
                "items": items,
                "subtotal": float(o["subtotal"]),
                "shippingFee": float(o["shipping_fee"]),
                "estimatedWeightKg": est_weight,
                "total": float(o["total_amount"]),
                "fulfillmentMethod": o["fulfillment_method"],
                "paymentMethod": o["payment_method"],
                "paymentStatus": o["payment_status"],
                "paymentPaidAt": o["payment_paid_at"].isoformat() if o.get("payment_paid_at") else None,
                "deliveryDate": o["delivery_date"].isoformat(),
                "timeSlot": o["time_slot"],
                "address": o["order_address"],
                "notes": o["order_notes"],
                "status": o["order_status"],
                "rejectionReason": o["rejection_reason"],
                "trackingNote": o["tracking_note"],
                "tempoDueDate": o["tempo_due_date"].isoformat() if o.get("tempo_due_date") else None,
                "paymentProofUrl": o.get("payment_proof_url"),
                "paymentProofNote": o.get("payment_proof_note"),
                "paymentProofUploadedAt": o["payment_proof_uploaded_at"].isoformat() if o.get("payment_proof_uploaded_at") else None,
                "deliveryProofUrl": o.get("delivery_proof_url"),
                "deliveryProofNote": o.get("delivery_proof_note"),
                "receivedByName": o.get("received_by_name"),
                "deliveredConfirmedAt": o["delivered_confirmed_at"].isoformat() if o.get("delivered_confirmed_at") else None,
                "review": reviews_map.get(o["order_id"]),
                "complaint": complaints_map.get(o["order_id"]),
                "createdAt": o["order_created_at"].date().isoformat(),
                "financeRecorded": o["finance_recorded"],
            }
        )
    return result


def _load_products_and_evaluations(
    conn: psycopg.Connection,
    where_clause: str,
    params: tuple[Any, ...],
    farmer_moderation: dict[str, dict[str, Any]],
    company_agg: dict[str, dict[str, Any]],
    today_weather: dict[str, Any] | None = None,
    field_blocks_by_company: dict[str, list[dict[str, Any]]] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
    product_rows = conn.execute(
        f"""
        SELECT
            l.listing_id,
            l.company_id,
            l.product_name AS name,
            l.product_category AS category_name,
            l.sub_category,
            l.product_unit,
            l.stock_available AS available_stock,
            l.stock_qty,
            l.stock_reserved,
            l.listing_price,
            l.listing_min_order,
            l.listing_status,
            l.harvest_date,
            l.shelf_life,
            l.photo_url,
            l.auto_deduct_stock,
            l.description,
            l.listing_active,
            l.moderation_status,
            l.moderation_reason,
            c.company_name AS farmer_name,
            COALESCE(c.company_phone, '') AS farmer_phone,
            COALESCE(c.owner_name, 'Petani Mitra') AS farmer_owner,
            COALESCE(c.company_address, c.city) AS location,
            c.distance_km,
            c.verification_status,
            c.account_status AS farmer_account_status
        FROM listings l
        JOIN companies c ON c.company_id = l.company_id
        WHERE {where_clause}
        ORDER BY l.listing_id ASC
        """,
        params,
    ).fetchall()

    listing_ids = [r["listing_id"] for r in product_rows]
    reviews_by_listing: dict[str, list[dict[str, Any]]] = {}
    if listing_ids:
        review_rows = conn.execute(
            """
            SELECT DISTINCT
                oi.listing_id,
                r.review_id,
                COALESCE(c.company_name, u.user_name) AS buyer_name,
                COALESCE(c.business_category, 'Buyer B2B') AS buyer_type,
                r.rating,
                r.comment,
                r.submitted_at
            FROM order_reviews r
            JOIN orders o ON o.order_id = r.order_id
            JOIN order_items oi ON oi.order_id = o.order_id
            JOIN users u ON u.user_id = o.buyer_id
            LEFT JOIN companies c ON c.company_id = u.company_id
            WHERE oi.listing_id = ANY(%s)
            ORDER BY r.review_id DESC
            """,
            (listing_ids,),
        ).fetchall()
        for rr in review_rows:
            reviews_by_listing.setdefault(rr["listing_id"], []).append(
                {
                    "id": rr["review_id"],
                    "buyerName": rr["buyer_name"],
                    "buyerType": rr["buyer_type"],
                    "rating": int(rr["rating"]),
                    "comment": rr["comment"],
                    "date": rr["submitted_at"].isoformat(),
                }
            )

    price_hist_by_listing: dict[str, list[dict[str, Any]]] = {}
    if listing_ids:
        try:
            ph_rows = conn.execute(
                """
                SELECT listing_id, old_price, new_price, changed_at
                FROM listing_price_history
                WHERE listing_id = ANY(%s)
                ORDER BY changed_at DESC
                LIMIT 200
                """,
                (listing_ids,),
            ).fetchall()
            for ph in ph_rows:
                price_hist_by_listing.setdefault(ph["listing_id"], []).append(
                    {
                        "oldPrice": float(ph["old_price"]),
                        "newPrice": float(ph["new_price"]),
                        "changedAt": ph["changed_at"].isoformat(),
                    }
                )
        except psycopg.Error:
            pass

    blocks_map = field_blocks_by_company or {}
    products: list[dict[str, Any]] = []
    freshness_map: dict[str, dict[str, Any]] = {}
    grade_map: dict[str, dict[str, Any]] = {}

    for row in product_rows:
        cid = row["company_id"]
        c_agg = company_agg.get(cid, {})
        farmer_rating = float(c_agg.get("rating", 4.9))
        item = {
            "id": row["listing_id"],
            "farmerId": cid,
            "farmerName": row["farmer_name"],
            "farmerPhone": row["farmer_phone"],
            "farmerOwner": row["farmer_owner"],
            "location": row["location"],
            "distanceKm": int(row["distance_km"] or 0),
            "farmerRating": farmer_rating,
            "farmerReviewCount": int(c_agg.get("reviewCount", 0)),
            "farmerCompletedOrders": int(c_agg.get("completedOrders", 0)),
            "farmerVerificationStatus": row["verification_status"],
            "farmerAccountStatus": row["farmer_account_status"],
            "name": row["name"],
            "subCategory": row["sub_category"],
            "category": row["category_name"],
            "grade": "Grade A",
            "stock": float(row["available_stock"]),
            "physicalStock": float(row["stock_qty"]),
            "reservedStock": float(row["stock_reserved"]),
            "unit": row["product_unit"],
            "price": float(row["listing_price"]),
            "moq": float(row["listing_min_order"]),
            "status": row["listing_status"],
            "harvestDate": row["harvest_date"].isoformat(),
            "shelfLife": row["shelf_life"],
            "photo": row["photo_url"],
            "autoDeductStock": row["auto_deduct_stock"],
            "description": row["description"],
            "active": bool(row["listing_active"]),
            "moderationStatus": row["moderation_status"],
            "moderationReason": row.get("moderation_reason"),
            "reviews": reviews_by_listing.get(row["listing_id"], []),
            "priceHistory": price_hist_by_listing.get(row["listing_id"], []),
        }
        eval_fresh = evaluate_product_freshness(item, today_weather)
        eval_grade = evaluate_product_grade(
            item,
            today_weather,
            blocks_map.get(cid, []),
            farmer_moderation.get(cid),
        )
        item["grade"] = eval_grade["grade"]
        freshness_map[item["id"]] = eval_fresh
        grade_map[item["id"]] = eval_grade
        products.append(item)

    return products, freshness_map, grade_map


def _build_farmer_moderation_map(
    conn: psycopg.Connection,
    company_agg: dict[str, dict[str, Any]],
) -> tuple[dict[str, dict[str, Any]], list[dict[str, Any]]]:
    all_farmer_rows = conn.execute(
        "SELECT * FROM companies WHERE company_type = 'petani' ORDER BY company_id ASC"
    ).fetchall()

    farmer_moderation: dict[str, dict[str, Any]] = {}
    partner_farmers: list[dict[str, Any]] = []
    for c in all_farmer_rows:
        cid = c["company_id"]
        c_agg = company_agg.get(cid, {})
        cnt = int(c_agg.get("badComplaintCount", 0))
        acc_status = c["account_status"]
        ver_status = c["verification_status"]
        banned_at_val = c["banned_at"].date().isoformat() if c.get("banned_at") is not None else None
        farmer_moderation[cid] = {
            "farmerId": cid,
            "farmerName": c["company_name"],
            "badComplaintCount": cnt,
            "warningThreshold": WARNING_COMPLAINT_THRESHOLD,
            "banThreshold": BAN_COMPLAINT_THRESHOLD,
            "status": acc_status,
            "verificationStatus": ver_status,
            "verificationNote": c.get("verification_note"),
            "banReason": c.get("ban_reason"),
            "bannedAt": banned_at_val,
        }

        if acc_status != "diblokir" and ver_status == "verified":
            if c_agg.get("hasReady"):
                avail_label, avail_tone = "Ready Stock", "primary"
            elif c_agg.get("hasPreorder"):
                avail_label, avail_tone = "Pre-Order", "warning"
            else:
                avail_label, avail_tone = "Ready Stock", "primary"

            partner_farmers.append(
                {
                    "id": cid,
                    "name": c["company_name"],
                    "initials": get_initials(c["company_name"]),
                    "phone": c.get("company_phone") or "",
                    "location": c["company_address"] or c["city"],
                    "distanceKm": int(c["distance_km"] or 0),
                    "rating": float(c_agg.get("rating", 4.9)),
                    "reviewCount": int(c_agg.get("reviewCount", 0)),
                    "onTimeRate": int(c["on_time_rate"] or 98),
                    "mainCommodities": c["main_commodities"],
                    "availabilityLabel": avail_label,
                    "availabilityTone": avail_tone,
                }
            )
    return farmer_moderation, partner_farmers


def _build_farmer_notifications(
    farmer_profile: dict[str, Any],
    products: list[dict[str, Any]],
    orders: list[dict[str, Any]],
    freshness_map: dict[str, dict[str, Any]],
    today_weather: dict[str, Any] | None,
) -> list[dict[str, Any]]:
    notifs: list[dict[str, Any]] = []

    if farmer_profile.get("verificationStatus") != "verified":
        notifs.append(
            {
                "id": f"notif-ver-{farmer_profile['verificationStatus']}",
                "targetRole": "petani",
                "title": "Status Verifikasi Kebun",
                "body": farmer_profile.get("verificationNote")
                or "Kebun sedang menunggu verifikasi Admin sebelum tampil di katalog pembeli.",
                "icon": "alert",
                "tone": "warning",
                "read": False,
                "createdAt": "Status Akun",
            }
        )

    bad_cnt = int(farmer_profile.get("badComplaintCount") or 0)
    if bad_cnt >= WARNING_COMPLAINT_THRESHOLD:
        notifs.append(
            {
                "id": f"notif-rep-{bad_cnt}",
                "targetRole": "petani",
                "title": f"Peringatan Reputasi Kebun ({bad_cnt}/3 Komplain)",
                "body": "1 komplain buruk lagi akan memblokir akun & katalog kebun secara otomatis.",
                "icon": "alert",
                "tone": "error",
                "read": False,
                "createdAt": "Otomatis",
            }
        )

    critical_products = [p for p in products if freshness_map.get(p["id"], {}).get("status") == "kritis"]
    if critical_products:
        names = ", ".join(p["name"] for p in critical_products[:3])
        extra = f" (+{len(critical_products) - 3} lainnya)" if len(critical_products) > 3 else ""
        notifs.append(
            {
                "id": "notif-freshness-alert",
                "targetRole": "petani",
                "title": f"Peringatan Umur Sayur: {len(critical_products)} Komoditas Kritis",
                "body": f"{names}{extra} tersisa ≤ 1 hari masa segar. Prioritaskan pengiriman atau perbarui melalui Edit Stok.",
                "icon": "calendar",
                "tone": "warning",
                "read": False,
                "createdAt": "Otomatis",
            }
        )

    for ord_item in orders:
        if ord_item["status"] == "komplain":
            comp = ord_item.get("complaint") or {}
            notifs.append(
                {
                    "id": f"notif-comp-{ord_item['id']}",
                    "targetRole": "petani",
                    "title": f"Komplain Aktif {ord_item['id']}",
                    "body": f"{ord_item['buyerName']} melaporkan {comp.get('category', 'kendala')} pada {comp.get('itemName', 'pesanan')}.",
                    "icon": "alert",
                    "tone": "error",
                    "read": False,
                    "createdAt": ord_item["createdAt"],
                }
            )
        elif ord_item["status"] in ("baru", "menunggu"):
            notifs.append(
                {
                    "id": f"notif-ord-new-{ord_item['id']}",
                    "targetRole": "petani",
                    "title": f"Pesanan Baru {ord_item['id']} Masuk",
                    "body": f"{ord_item['buyerName']} memesan {len(ord_item['items'])} komoditas (Rp {int(ord_item['total']):,}).".replace(",", "."),
                    "icon": "truck",
                    "tone": "primary",
                    "read": False,
                    "createdAt": ord_item["createdAt"],
                }
            )
        elif ord_item.get("paymentProofUrl") and ord_item["paymentStatus"] != "lunas" and ord_item["status"] != "dibatalkan":
            notifs.append(
                {
                    "id": f"notif-payproof-{ord_item['id']}",
                    "targetRole": "petani",
                    "title": f"Bukti Transfer Diunggah ({ord_item['id']})",
                    "body": f"{ord_item['buyerName']} mengunggah bukti transfer. Periksa & klik Tandai Lunas.",
                    "icon": "check",
                    "tone": "primary",
                    "read": False,
                    "createdAt": "Menunggu Cek",
                }
            )

    if today_weather and int(today_weather.get("rainChance", 0)) >= 70:
        notifs.append(
            {
                "id": f"notif-rain-{today_weather.get('dateLabel', 'today')}",
                "targetRole": "petani",
                "title": f"Peringatan Hujan {today_weather['rainChance']}% Hari Ini",
                "body": f"{today_weather.get('condition', 'Hujan')} · Kelembapan {today_weather.get('humidity', 80)}%. Majukan jadwal petik pagi.",
                "icon": "alert",
                "tone": "warning",
                "read": False,
                "createdAt": "Cuaca Live",
            }
        )

    for p in products:
        if p["stock"] <= 15:
            notifs.append(
                {
                    "id": f"notif-lowstock-{p['id']}",
                    "targetRole": "petani",
                    "title": f"Stok {p['name']} Menipis",
                    "body": f"Tersisa {p['stock']:g} {p['unit']} di katalog. Pertimbangkan tambah stok panen.",
                    "icon": "stock",
                    "tone": "warning",
                    "read": False,
                    "createdAt": "Stok",
                }
            )

    return notifs[:30]


def _build_buyer_notifications(
    buyer_profile: dict[str, Any],
    orders: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    notifs: list[dict[str, Any]] = []
    ts = buyer_profile.get("tempoSummary") or {}
    if ts.get("isOverdue"):
        notifs.append(
            {
                "id": f"notif-tempo-overdue-{ts['overdueCount']}",
                "targetRole": "buyer",
                "title": f"{ts['overdueCount']} Tagihan Tempo Jatuh Tempo",
                "body": "Lunasi tagihan Tempo 14 Hari yang terlambat agar fasilitas Tempo aktif kembali.",
                "icon": "alert",
                "tone": "error",
                "read": False,
                "createdAt": "Tempo B2B",
            }
        )

    for ord_item in orders[:15]:
        if ord_item["status"] == "dikirim":
            notifs.append(
                {
                    "id": f"notif-ship-{ord_item['id']}",
                    "targetRole": "buyer",
                    "title": f"{ord_item['id']} Sedang Dikirim",
                    "body": f"{ord_item['farmerName']}: {ord_item.get('trackingNote') or 'Kurir kebun sedang menuju lokasi Anda.'}",
                    "icon": "truck",
                    "tone": "primary",
                    "read": False,
                    "createdAt": ord_item["deliveryDate"],
                }
            )
        elif ord_item["status"] in ("dikonfirmasi", "dikemas"):
            notifs.append(
                {
                    "id": f"notif-proc-{ord_item['id']}-{ord_item['status']}",
                    "targetRole": "buyer",
                    "title": f"{ord_item['id']} {ord_item['status'].capitalize()}",
                    "body": f"{ord_item['farmerName']} sedang menyiapkan pesanan Anda untuk {ord_item['deliveryDate']}.",
                    "icon": "check",
                    "tone": "primary",
                    "read": False,
                    "createdAt": ord_item["createdAt"],
                }
            )
        elif ord_item.get("complaint") and (
            ord_item["complaint"].get("adminDecision") or ord_item["complaint"].get("farmerResponseNote")
        ):
            notifs.append(
                {
                    "id": f"notif-comp-res-{ord_item['id']}",
                    "targetRole": "buyer",
                    "title": f"Pembaruan Komplain {ord_item['id']}",
                    "body": ord_item["complaint"].get("adminNote")
                    or ord_item["complaint"].get("farmerResponseNote")
                    or "Komplain Anda telah ditindaklanjuti.",
                    "icon": "check",
                    "tone": "primary",
                    "read": False,
                    "createdAt": "Resolusi",
                }
            )

    return notifs[:30]


def _build_admin_notifications(
    partner_records: list[dict[str, Any]],
    orders: list[dict[str, Any]],
    products: list[dict[str, Any]],
    freshness_map: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    notifs: list[dict[str, Any]] = []
    for p in partner_records:
        if p["verificationStatus"] == "pending":
            notifs.append(
                {
                    "id": f"notif-adm-ver-{p['companyId']}",
                    "targetRole": "admin",
                    "title": f"Mitra Menunggu Verifikasi: {p['name']}",
                    "body": f"{'Kebun Petani' if p['roleType'] == 'petani' else 'Buyer B2B'} ({p['email']}) menunggu tinjauan Admin.",
                    "icon": "alert",
                    "tone": "warning",
                    "read": False,
                    "createdAt": p["registeredAt"],
                }
            )
    for o in orders:
        if o["status"] == "komplain":
            notifs.append(
                {
                    "id": f"notif-adm-disp-{o['id']}",
                    "targetRole": "admin",
                    "title": f"Sengketa Komplain Aktif: {o['id']}",
                    "body": f"{o['buyerName']} vs {o['farmerName']} ({(o.get('complaint') or {}).get('category', 'Komplain')}).",
                    "icon": "alert",
                    "tone": "error",
                    "read": False,
                    "createdAt": o["createdAt"],
                }
            )
    crit_cnt = sum(1 for p in products if freshness_map.get(p["id"], {}).get("status") == "kritis")
    if crit_cnt > 0:
        notifs.append(
            {
                "id": f"notif-adm-crit-{crit_cnt}",
                "targetRole": "admin",
                "title": f"{crit_cnt} Produk Berstatus Kesegaran Kritis",
                "body": "Periksa tab Audit Grade & Produk untuk memastikan kelayakan edar katalog.",
                "icon": "calendar",
                "tone": "warning",
                "read": False,
                "createdAt": "Otomatis",
            }
        )
    return notifs[:30]


def build_app_state(conn: psycopg.Connection, current_user: dict[str, Any]) -> dict[str, Any]:
    raw_role = current_user["user_role"]
    if raw_role in ("petani", "petugas"):
        active_role = "petani"
    elif raw_role == "admin":
        active_role = "admin"
    else:
        active_role = "buyer"

    company_agg = _load_company_aggregates(conn)
    farmer_moderation, partner_farmers = _build_farmer_moderation_map(conn, company_agg)

    # ------------------------------------------------------------------
    # ROLE 1: PETANI MITRA
    # ------------------------------------------------------------------
    if active_role == "petani":
        farmer_company_id = current_user["company_id"]
        company = conn.execute(
            "SELECT * FROM companies WHERE company_id = %s",
            (farmer_company_id,),
        ).fetchone()
        mod_entry = farmer_moderation.get(farmer_company_id, {})
        owner_display = (company.get("owner_name") if company else None) or current_user["user_name"]
        location_str = (
            (company.get("company_address") or company.get("city")) if company else "Bandung"
        )
        dist_km = int(company["distance_km"]) if company else 18
        farmer_profile = {
            "id": farmer_company_id,
            "userId": current_user["user_id"],
            "name": owner_display,
            "initials": get_initials(owner_display),
            "farmName": company["company_name"] if company else "Kebun Mitra",
            "location": location_str,
            "distanceLabel": f"{dist_km} km dari pusat kota",
            "mainCommodities": company["main_commodities"] if company else "",
            "phone": company["company_phone"] if company else "",
            "email": current_user["user_email"],
            "accountStatus": mod_entry.get("status", "aktif"),
            "badComplaintCount": mod_entry.get("badComplaintCount", 0),
            "banReason": mod_entry.get("banReason"),
            "bannedAt": mod_entry.get("bannedAt"),
            "verificationStatus": (company.get("verification_status") if company else None) or "pending",
            "verificationNote": company.get("verification_note") if company else None,
            "verificationData": sign_verification_data_urls(
                (company.get("verification_data") if company else None) or {},
                current_user["user_id"],
            ),
            "category": (company.get("business_category") if company else None) or "Pertanian Organik",
            "distanceKm": dist_km,
            "receivingHours": (company.get("receiving_hours") if company else None) or "06:00 - 16:00 WIB",
        }

        weather_payload = get_live_weather_safe(location_str)
        weather_forecast = weather_payload["forecast"]
        weather_meta = weather_payload["meta"]
        today_weather = weather_forecast[0] if weather_forecast else None

        prelim_blocks = build_dynamic_field_blocks(company, [], today_weather)
        products, freshness_map, grade_map = _load_products_and_evaluations(
            conn,
            "l.company_id = %s AND l.listing_active = TRUE",
            (farmer_company_id,),
            farmer_moderation,
            company_agg,
            today_weather,
            {farmer_company_id: prelim_blocks},
        )
        field_blocks = build_dynamic_field_blocks(company, products, today_weather)

        orders = _map_order_rows(conn, "o.company_id = %s", (farmer_company_id,), grade_map)

        tx_rows = conn.execute(
            "SELECT * FROM transactions WHERE company_id = %s ORDER BY tx_date DESC, created_at DESC",
            (farmer_company_id,),
        ).fetchall()
        transactions = [
            {
                "id": t["tx_id"],
                "type": t["tx_type"],
                "category": t["tx_category"],
                "amount": float(t["tx_amount"]),
                "date": t["tx_date"].isoformat(),
                "linkedRef": t["linked_ref"],
                "note": t["tx_note"],
                "isAutoFromOrder": t["is_auto_from_order"],
            }
            for t in tx_rows
        ]

        notifications = _build_farmer_notifications(
            farmer_profile, products, orders, freshness_map, today_weather
        )
        weather_advisories = build_farm_weather_advisories(products, weather_forecast, field_blocks)
        storage_guides = get_distinct_storage_guides_for_products(products)

        return {
            "currentRole": "petani",
            "farmerProfile": farmer_profile,
            "buyerProfile": None,
            "adminProfile": None,
            "partnerFarmers": partner_farmers,
            "farmerModeration": {farmer_company_id: mod_entry} if mod_entry else {},
            "products": products,
            "cart": [],
            "orders": orders,
            "transactions": transactions,
            "weatherForecast": weather_forecast,
            "weatherMeta": weather_meta,
            "fieldBlocks": field_blocks,
            "weatherChecklist": [],
            "gardenNotes": [],
            "favoriteFarmerIds": [],
            "notifications": notifications,
            "freshnessMap": freshness_map,
            "gradeMap": grade_map,
            "weatherAdvisories": weather_advisories,
            "storageGuides": storage_guides,
            "partnerRecords": [],
            "adminAuditLogs": [],
            "notificationDeliveries": [],
        }

    # ------------------------------------------------------------------
    # ROLE 2: BUYER B2B
    # ------------------------------------------------------------------
    if active_role == "buyer":
        buyer_user_id = current_user["user_id"]
        company = None
        if current_user.get("company_id"):
            company = conn.execute(
                "SELECT * FROM companies WHERE company_id = %s",
                (current_user["company_id"],),
            ).fetchone()

        addresses_rows = conn.execute(
            """
            SELECT address_id, address_text, is_default
            FROM buyer_addresses
            WHERE buyer_user_id = %s
            ORDER BY is_default DESC, sort_order ASC, address_id ASC
            """,
            (buyer_user_id,),
        ).fetchall()
        addresses = [r["address_text"] for r in addresses_rows]
        if not addresses and company and company.get("company_address"):
            addresses = [company["company_address"]]
        selected_idx = 0
        for idx, row in enumerate(addresses_rows):
            if row["is_default"]:
                selected_idx = idx
                break

        buyer_name = company["company_name"] if company else current_user["user_name"]
        tempo_summary = get_tempo_usage_summary(conn, buyer_user_id)
        buyer_profile = {
            "id": buyer_user_id,
            "companyId": current_user.get("company_id"),
            "businessName": buyer_name,
            "initials": get_initials(buyer_name),
            "businessType": company["business_category"] if company else "Restoran / Horeca",
            "city": company["city"] if company else "Bandung",
            "addresses": addresses,
            "addressItems": [
                {"id": r["address_id"], "text": r["address_text"], "isDefault": r["is_default"]}
                for r in addresses_rows
            ],
            "selectedAddressIndex": selected_idx,
            "receivingHours": company["receiving_hours"] if company else "06:00 - 10:00 WIB",
            "phone": company["company_phone"] if company else "",
            "email": current_user["user_email"],
            "verificationStatus": (company.get("verification_status") if company else "pending") or "pending",
            "verificationNote": company.get("verification_note") if company else None,
            "tempoEnabled": tempo_summary["tempoEnabled"],
            "tempoLimit": tempo_summary["tempoLimit"],
            "tempoSummary": tempo_summary,
        }

        products, freshness_map, grade_map = _load_products_and_evaluations(
            conn,
            """
            l.listing_active = TRUE
            AND l.moderation_status = 'active'
            AND c.account_status <> 'diblokir'
            AND c.verification_status = 'verified'
            """,
            (),
            farmer_moderation,
            company_agg,
            None,
        )

        orders = _map_order_rows(conn, "o.buyer_id = %s", (buyer_user_id,), grade_map)
        favorite_farmer_ids = [
            f["company_id"]
            for f in conn.execute(
                """
                SELECT ff.company_id
                FROM favorite_farmers ff
                JOIN companies c ON c.company_id = ff.company_id
                WHERE ff.buyer_user_id = %s
                  AND c.account_status <> 'diblokir'
                  AND c.verification_status = 'verified'
                """,
                (buyer_user_id,),
            ).fetchall()
        ]
        notifications = _build_buyer_notifications(buyer_profile, orders)

        return {
            "currentRole": "buyer",
            "farmerProfile": None,
            "buyerProfile": buyer_profile,
            "adminProfile": None,
            "partnerFarmers": partner_farmers,
            "farmerModeration": farmer_moderation,
            "products": products,
            "cart": [],
            "orders": orders,
            "transactions": [],
            "weatherForecast": [],
            "weatherMeta": None,
            "fieldBlocks": [],
            "weatherChecklist": [],
            "gardenNotes": [],
            "favoriteFarmerIds": favorite_farmer_ids,
            "notifications": notifications,
            "freshnessMap": freshness_map,
            "gradeMap": grade_map,
            "weatherAdvisories": [],
            "storageGuides": [],
            "partnerRecords": [],
            "adminAuditLogs": [],
            "notificationDeliveries": [],
        }

    # ------------------------------------------------------------------
    # ROLE 3: ADMIN PENGAWAS PLATFORM
    # ------------------------------------------------------------------
    admin_profile = {
        "id": current_user["user_id"],
        "name": current_user["user_name"],
        "email": current_user["user_email"],
        "initials": get_initials(current_user["user_name"]),
    }

    products, freshness_map, grade_map = _load_products_and_evaluations(
        conn,
        "l.listing_active = TRUE",
        (),
        farmer_moderation,
        company_agg,
        None,
    )
    orders = _map_order_rows(conn, "1 = 1", (), grade_map)

    partner_rows = conn.execute(
        """
        SELECT c.*,
               u.user_id AS owner_user_id,
               u.user_email AS owner_email,
               u.user_name AS owner_user_name,
               (SELECT COUNT(*) FROM listings l WHERE l.company_id = c.company_id AND l.listing_active = TRUE) AS listing_count,
               (SELECT COUNT(*) FROM orders o WHERE o.company_id = c.company_id OR o.buyer_id = u.user_id) AS order_count,
               COALESCE((
                   SELECT SUM(o.total_amount)
                   FROM orders o
                   WHERE o.buyer_id = u.user_id
                     AND o.payment_method = 'tempo'
                     AND o.payment_status <> 'lunas'
                     AND o.order_status <> 'dibatalkan'
               ), 0) AS used_tempo
        FROM companies c
        LEFT JOIN LATERAL (
            SELECT user_id, user_email, user_name
            FROM users
            WHERE company_id = c.company_id
            ORDER BY user_id ASC
            LIMIT 1
        ) u ON TRUE
        ORDER BY
            CASE WHEN c.verification_status = 'pending' THEN 0 ELSE 1 END,
            c.created_at DESC,
            c.company_id ASC
        """
    ).fetchall()

    partner_records = []
    for r in partner_rows:
        vdata = r.get("verification_data") or {}
        if not isinstance(vdata, dict):
            vdata = {}
        is_farmer_row = r["company_type"] == "petani"
        has_complete_verif = (
            bool(
                vdata.get("nik")
                and vdata.get("landArea")
                and vdata.get("bankAccountNumber")
                and vdata.get("ktpPhotoUrl")
                and vdata.get("farmPhotoUrl")
            )
            if is_farmer_row
            else True
        )
        signed_vdata = sign_verification_data_urls(vdata, current_user["user_id"])
        partner_records.append(
            {
                "companyId": r["company_id"],
                "userId": r["owner_user_id"],
                "name": r["company_name"],
                "roleType": "petani" if is_farmer_row else "buyer",
                "category": r["business_category"],
                "ownerName": r["owner_name"] or r["owner_user_name"] or r["company_name"],
                "email": r["owner_email"] or "-",
                "phone": r["company_phone"] or "-",
                "location": r["company_address"] or r["city"],
                "city": r.get("city") or "",
                "distanceKm": int(r.get("distance_km") or 0),
                "mainCommodities": r.get("main_commodities") or "",
                "receivingHours": r.get("receiving_hours") or "",
                "verificationStatus": r["verification_status"],
                "verificationNote": r.get("verification_note"),
                "verificationData": signed_vdata,
                "hasCompleteVerificationData": has_complete_verif,
                "accountStatus": r["account_status"],
                "badComplaintCount": int((company_agg.get(r["company_id"]) or {}).get("badComplaintCount", 0)),
                "banReason": r.get("ban_reason"),
                "tempoEnabled": float(r.get("tempo_limit") or 0) > 0,
                "tempoLimit": float(r.get("tempo_limit") or 0),
                "usedTempo": float(r.get("used_tempo") or 0),
                "listingCount": int(r.get("listing_count") or 0),
                "orderCount": int(r.get("order_count") or 0),
                "registeredAt": r["created_at"].date().isoformat(),
            }
        )

    audit_rows = conn.execute(
        "SELECT * FROM admin_audit_logs ORDER BY created_at DESC, log_id DESC LIMIT 100"
    ).fetchall()
    admin_audit_logs = [
        {
            "id": a["log_id"],
            "adminUserId": a["admin_user_id"],
            "adminEmail": a["admin_email"],
            "actionType": a["action_type"],
            "targetType": a["target_type"],
            "targetId": a["target_id"],
            "summary": a["summary"],
            "beforeValue": a["before_value"] or {},
            "afterValue": a["after_value"] or {},
            "ipAddress": a["ip_address"],
            "createdAt": a["created_at"].isoformat(),
        }
        for a in audit_rows
    ]

    notifications = _build_admin_notifications(partner_records, orders, products, freshness_map)

    return {
        "currentRole": "admin",
        "farmerProfile": None,
        "buyerProfile": None,
        "adminProfile": admin_profile,
        "partnerFarmers": partner_farmers,
        "farmerModeration": farmer_moderation,
        "products": products,
        "cart": [],
        "orders": orders,
        "transactions": [],
        "weatherForecast": [],
        "weatherMeta": None,
        "fieldBlocks": [],
        "weatherChecklist": [],
        "gardenNotes": [],
        "favoriteFarmerIds": [],
        "notifications": notifications,
        "freshnessMap": freshness_map,
        "gradeMap": grade_map,
        "weatherAdvisories": [],
        "storageGuides": [],
        "partnerRecords": partner_records,
        "adminAuditLogs": admin_audit_logs,
        "notificationDeliveries": get_recent_deliveries(),
    }
