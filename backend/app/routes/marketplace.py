from datetime import date, timedelta
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException

from ..db import get_db
from ..schemas import (
    CheckoutRequest,
    ProductUpsertRequest,
    QuickOrderRequest,
    ReorderRequest,
    StockAdjustRequest,
)
from ..services.farm_advisor import evaluate_product_freshness
from ..services.notification_service import dispatch_outbound_notification
from ..services.order_logic import insert_order_items, money
from ..services.security import require_buyer, require_farmer
from ..services.state_builder import (
    DEFAULT_TEMPO_DAYS,
    build_app_state,
    calculate_order_weight_kg,
    calculate_shipping_fee,
    get_tempo_usage_summary,
)

router = APIRouter(prefix="/api", tags=["marketplace"])


def _validate_tempo_eligibility(conn, buyer_user_id: str, new_tempo_amount: float) -> date:
    summary = get_tempo_usage_summary(conn, buyer_user_id)
    if summary["verificationStatus"] == "rejected":
        raise HTTPException(
            status_code=403,
            detail="Akun buyer ditolak oleh Admin. Hubungi pengawas platform untuk peninjauan ulang.",
        )
    if not summary["tempoEnabled"]:
        raise HTTPException(
            status_code=400,
            detail="Fasilitas Tempo 14 Hari belum diaktifkan untuk akun Anda. Gunakan Transfer Bank atau COD, atau ajukan aktivasi ke Admin.",
        )
    if summary["isOverdue"]:
        raise HTTPException(
            status_code=400,
            detail=f"Ada {summary['overdueCount']} tagihan Tempo yang melewati jatuh tempo. Lunasi terlebih dahulu sebelum memesan dengan Tempo.",
        )
    if summary["usedAmount"] + new_tempo_amount > summary["tempoLimit"]:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Total tagihan Tempo akan melebihi plafon (sisa limit Rp {int(summary['remainingLimit']):,}). "
                "Kurangi jumlah pesanan atau pilih Transfer/COD."
            ).replace(",", "."),
        )
    return date.today() + timedelta(days=DEFAULT_TEMPO_DAYS)


def _check_listing_available_for_buyer(row: dict | None, qty: float) -> None:
    if not row or not row["listing_active"]:
        raise HTTPException(status_code=404, detail="Produk tidak ditemukan atau sudah dinonaktifkan.")
    if row.get("moderation_status", "active") != "active":
        raise HTTPException(status_code=400, detail="Produk sedang dalam peninjauan/takedown Admin.")
    if row.get("account_status") == "diblokir":
        raise HTTPException(status_code=400, detail="Kebun pemasok sedang diblokir sementara oleh pengawas platform.")
    if row.get("verification_status", "verified") != "verified":
        raise HTTPException(status_code=400, detail="Kebun pemasok masih menunggu verifikasi Admin dan belum dapat dipesan.")
    if qty < float(row["listing_min_order"]):
        raise HTTPException(
            status_code=400,
            detail=f"Jumlah minimal order {row['product_name']} adalah {float(row['listing_min_order']):g} {row['product_unit']}.",
        )
    avail = max(0.0, float(row["stock_qty"]) - float(row["stock_reserved"]))
    if qty > avail:
        raise HTTPException(
            status_code=400,
            detail=f"Stok tersedia {row['product_name']} hanya {avail:g} {row['product_unit']}.",
        )


@router.post("/products")
def create_product(
    payload: ProductUpsertRequest,
    background_tasks: BackgroundTasks,
    current_user=Depends(require_farmer),
    conn=Depends(get_db),
):
    company_id = current_user["company_id"]
    farmer_status = conn.execute(
        "SELECT account_status, company_name, company_phone FROM companies WHERE company_id = %s",
        (company_id,),
    ).fetchone()
    if farmer_status and farmer_status["account_status"] == "diblokir":
        raise HTTPException(
            status_code=403,
            detail="Akun kebun Anda sedang diblokir karena melebihi batas komplain. Hubungi Admin untuk peninjauan.",
        )

    photo_url = payload.photo.strip() or "assets/images/tomat_ceri_organik_1796308317467.jpg"
    harvest_date = date.fromisoformat(payload.harvest_date)

    with conn.transaction():
        created = conn.execute(
            """
            INSERT INTO listings (
                company_id, product_name, product_category, sub_category, product_unit,
                stock_qty, stock_reserved, listing_price, listing_min_order,
                listing_status, harvest_date, shelf_life, photo_url,
                auto_deduct_stock, description, listing_active
            )
            VALUES (%s, %s, %s, %s, %s, %s, 0, %s, %s, %s, %s, %s, %s, %s, %s, TRUE)
            RETURNING listing_id
            """,
            (
                company_id,
                payload.name.strip(),
                payload.category,
                payload.sub_category.strip(),
                payload.unit,
                payload.stock,
                money(payload.price),
                payload.moq,
                payload.status,
                harvest_date,
                payload.shelf_life.strip(),
                photo_url,
                payload.auto_deduct_stock,
                payload.description.strip(),
            ),
        ).fetchone()
        listing_id = created["listing_id"]

        if payload.stock > 0:
            conn.execute(
                """
                INSERT INTO stock_movements (listing_id, movement_type, movement_qty, movement_note)
                VALUES (%s, 'masuk', %s, 'Tambah stok panen dari web')
                """,
                (listing_id, payload.stock),
            )

    fresh_check = evaluate_product_freshness(
        {
            "id": listing_id,
            "name": payload.name.strip(),
            "subCategory": payload.sub_category.strip(),
            "category": payload.category,
            "status": payload.status,
            "harvestDate": payload.harvest_date,
        }
    )
    if fresh_check["status"] == "kritis":
        background_tasks.add_task(
            dispatch_outbound_notification,
            "critical_freshness",
            f"Stok Panen Kritis: {payload.name.strip()}",
            f"Produk {payload.name.strip()} di {farmer_status['company_name'] if farmer_status else 'Kebun'} tersisa <= 1 hari masa segar. Segera prioritaskan pengiriman.",
            (farmer_status or {}).get("company_phone") or "",
            current_user["user_email"],
            {"companyId": company_id, "productName": payload.name.strip()},
        )

    return build_app_state(conn, current_user)


@router.put("/products/{listing_id}")
def update_product(
    listing_id: str,
    payload: ProductUpsertRequest,
    current_user=Depends(require_farmer),
    conn=Depends(get_db),
):
    company_id = current_user["company_id"]
    with conn.transaction():
        existing = conn.execute(
            """
            SELECT listing_id, company_id, photo_url, stock_qty, stock_reserved
            FROM listings
            WHERE listing_id = %s
            FOR UPDATE
            """,
            (listing_id,),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Produk tidak ditemukan.")
        if existing["company_id"] != company_id:
            raise HTTPException(status_code=403, detail="Anda tidak memiliki izin mengubah produk kebun lain.")

        photo_url = payload.photo.strip() or existing["photo_url"] or "assets/images/tomat_ceri_organik_1796308317467.jpg"
        new_stock_qty = float(existing["stock_reserved"]) + float(payload.stock)
        delta_qty = new_stock_qty - float(existing["stock_qty"])

        conn.execute(
            """
            UPDATE listings
            SET product_name = %s,
                product_category = %s,
                sub_category = %s,
                product_unit = %s,
                stock_qty = %s,
                listing_price = %s,
                listing_min_order = %s,
                listing_status = %s,
                harvest_date = %s,
                shelf_life = %s,
                photo_url = %s,
                auto_deduct_stock = %s,
                description = %s
            WHERE listing_id = %s
            """,
            (
                payload.name.strip(),
                payload.category,
                payload.sub_category.strip(),
                payload.unit,
                new_stock_qty,
                money(payload.price),
                payload.moq,
                payload.status,
                date.fromisoformat(payload.harvest_date),
                payload.shelf_life.strip(),
                photo_url,
                payload.auto_deduct_stock,
                payload.description.strip(),
                listing_id,
            ),
        )
        if abs(delta_qty) > 0:
            mov_type = "masuk" if delta_qty > 0 else "penyesuaian"
            conn.execute(
                """
                INSERT INTO stock_movements (listing_id, movement_type, movement_qty, movement_note)
                VALUES (%s, %s, %s, 'Pembaruan stok via Edit Komoditas')
                """,
                (listing_id, mov_type, abs(delta_qty)),
            )

    return build_app_state(conn, current_user)


@router.patch("/products/{listing_id}/stock")
def adjust_stock(
    listing_id: str,
    payload: StockAdjustRequest,
    current_user=Depends(require_farmer),
    conn=Depends(get_db),
):
    company_id = current_user["company_id"]
    with conn.transaction():
        row = conn.execute(
            """
            SELECT listing_id, company_id, stock_qty, stock_reserved
            FROM listings
            WHERE listing_id = %s
            FOR UPDATE
            """,
            (listing_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Produk tidak ditemukan.")
        if row["company_id"] != company_id:
            raise HTTPException(status_code=403, detail="Anda tidak memiliki izin mengubah stok kebun lain.")

        new_qty = max(float(row["stock_reserved"]), float(row["stock_qty"]) + payload.delta)
        diff = abs(new_qty - float(row["stock_qty"]))
        conn.execute("UPDATE listings SET stock_qty = %s WHERE listing_id = %s", (new_qty, listing_id))

        if diff > 0:
            mov_type = "masuk" if payload.delta >= 0 else "penyesuaian"
            conn.execute(
                """
                INSERT INTO stock_movements (listing_id, movement_type, movement_qty, movement_note)
                VALUES (%s, %s, %s, 'Penyesuaian stok cepat')
                """,
                (listing_id, mov_type, diff),
            )
    return build_app_state(conn, current_user)


@router.delete("/products/{listing_id}")
def delete_product(
    listing_id: str,
    current_user=Depends(require_farmer),
    conn=Depends(get_db),
):
    company_id = current_user["company_id"]
    with conn.transaction():
        row = conn.execute(
            "SELECT listing_id, company_id FROM listings WHERE listing_id = %s",
            (listing_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Produk tidak ditemukan.")
        if row["company_id"] != company_id:
            raise HTTPException(status_code=403, detail="Anda tidak memiliki izin menonaktifkan produk kebun lain.")
        conn.execute("UPDATE listings SET listing_active = FALSE WHERE listing_id = %s", (listing_id,))
    return build_app_state(conn, current_user)


@router.post("/favorites/{company_id}/toggle")
def toggle_favorite_farmer(
    company_id: str,
    current_user=Depends(require_buyer),
    conn=Depends(get_db),
):
    buyer_id = current_user["user_id"]
    with conn.transaction():
        exists = conn.execute(
            "SELECT 1 FROM favorite_farmers WHERE buyer_user_id = %s AND company_id = %s",
            (buyer_id, company_id),
        ).fetchone()
        if exists:
            conn.execute(
                "DELETE FROM favorite_farmers WHERE buyer_user_id = %s AND company_id = %s",
                (buyer_id, company_id),
            )
        else:
            farmer_ok = conn.execute(
                """
                SELECT 1 FROM companies
                WHERE company_id = %s
                  AND company_type = 'petani'
                  AND account_status <> 'diblokir'
                  AND verification_status = 'verified'
                """,
                (company_id,),
            ).fetchone()
            if not farmer_ok:
                raise HTTPException(status_code=404, detail="Pemasok belum terverifikasi atau tidak aktif.")
            conn.execute(
                "INSERT INTO favorite_farmers (buyer_user_id, company_id) VALUES (%s, %s)",
                (buyer_id, company_id),
            )
    return build_app_state(conn, current_user)


@router.post("/orders/checkout")
def checkout_cart(
    payload: CheckoutRequest,
    background_tasks: BackgroundTasks,
    current_user=Depends(require_buyer),
    conn=Depends(get_db),
):
    buyer_id = current_user["user_id"]
    buyer_name = current_user.get("company_name") or current_user["user_name"]
    created_orders_info: list[dict] = []

    merged_inputs: dict[str, dict] = {}
    for inp in payload.items:
        lid = inp.listing_id.strip()
        if lid in merged_inputs:
            merged_inputs[lid]["qty"] += float(inp.qty)
            if inp.notes.strip():
                merged_inputs[lid]["notes"] = inp.notes.strip()
        else:
            merged_inputs[lid] = {
                "listing_id": lid,
                "qty": float(inp.qty),
                "delivery_date": inp.delivery_date,
                "time_slot": inp.time_slot or "06:00 - 09:00",
                "notes": inp.notes.strip(),
            }

    listing_ids = list(merged_inputs.keys())

    with conn.transaction():
        if current_user.get("verification_status") == "rejected":
            raise HTTPException(status_code=403, detail="Akun Anda ditolak oleh Admin dan tidak dapat membuat pesanan.")

        rows = conn.execute(
            """
            SELECT l.listing_id, l.company_id, l.product_name, l.product_unit,
                   l.listing_price, l.listing_min_order, l.listing_active,
                   l.moderation_status, l.auto_deduct_stock,
                   l.stock_qty, l.stock_reserved,
                   c.distance_km, c.company_name AS farmer_name, c.company_phone AS farmer_phone,
                   c.account_status, c.verification_status
            FROM listings l
            JOIN companies c ON c.company_id = l.company_id
            WHERE l.listing_id = ANY(%s)
            ORDER BY l.listing_id ASC
            FOR UPDATE OF l
            """,
            (listing_ids,),
        ).fetchall()

        rows_by_id = {r["listing_id"]: r for r in rows}
        grouped: dict[str, list[dict]] = {}
        for lid, inp in merged_inputs.items():
            row = rows_by_id.get(lid)
            _check_listing_available_for_buyer(row, inp["qty"])
            grouped.setdefault(row["company_id"], []).append({**row, **inp})

        planned_orders = []
        grand_total = 0.0
        for farmer_cid, items in grouped.items():
            plan = payload.per_farmer_plans.get(farmer_cid)
            method = plan.fulfillment_method if plan else "delivery"
            raw_date = plan.delivery_date if plan and plan.delivery_date else items[0]["delivery_date"]
            del_date = date.fromisoformat(raw_date) if raw_date else (date.today() + timedelta(days=1))
            t_slot = (plan.time_slot if plan and plan.time_slot else items[0]["time_slot"]) or "06:00 - 09:00"
            combined_notes = (
                plan.notes.strip()
                if plan and plan.notes.strip()
                else "; ".join(i["notes"] for i in items if i["notes"])
            )
            subtotal = sum(float(i["listing_price"]) * float(i["qty"]) for i in items)
            weight_kg = calculate_order_weight_kg(
                [{"qty": float(i["qty"]), "unit": i["product_unit"]} for i in items]
            )
            shipping_fee = calculate_shipping_fee(
                subtotal,
                int(items[0]["distance_km"] or 18),
                method,
                weight_kg,
            )
            total_amount = subtotal + shipping_fee
            grand_total += total_amount
            planned_orders.append(
                {
                    "farmer_cid": farmer_cid,
                    "farmer_name": items[0]["farmer_name"],
                    "farmer_phone": items[0]["farmer_phone"],
                    "items": items,
                    "method": method,
                    "del_date": del_date,
                    "t_slot": t_slot,
                    "notes": combined_notes,
                    "subtotal": subtotal,
                    "shipping_fee": shipping_fee,
                    "weight_kg": weight_kg,
                    "total_amount": total_amount,
                }
            )

        tempo_due_date = None
        if payload.payment_method == "tempo":
            tempo_due_date = _validate_tempo_eligibility(conn, buyer_id, grand_total)

        pay_status = "tempo" if payload.payment_method == "tempo" else "belum_bayar"
        for po in planned_orders:
            sub_dec = money(po["subtotal"])
            ship_dec = money(po["shipping_fee"])
            tot_dec = sub_dec + ship_dec
            ord_row = conn.execute(
                """
                INSERT INTO orders (
                    buyer_id, company_id, order_status, fulfillment_method, payment_method, payment_status,
                    subtotal, shipping_fee, total_amount, delivery_date, time_slot,
                    order_address, order_notes, tempo_due_date
                )
                VALUES (%s, %s, 'baru', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING order_id
                """,
                (
                    buyer_id,
                    po["farmer_cid"],
                    po["method"],
                    payload.payment_method,
                    pay_status,
                    sub_dec,
                    ship_dec,
                    tot_dec,
                    po["del_date"],
                    po["t_slot"],
                    payload.address.strip(),
                    po["notes"],
                    tempo_due_date,
                ),
            ).fetchone()
            order_id = ord_row["order_id"]

            insert_order_items(conn, order_id, po["items"])

            created_orders_info.append(
                {
                    "orderId": order_id,
                    "farmerPhone": po["farmer_phone"] or "",
                    "farmerName": po["farmer_name"],
                    "totalAmount": float(tot_dec),
                    "weightKg": po["weight_kg"],
                }
            )

    for info in created_orders_info:
        background_tasks.add_task(
            dispatch_outbound_notification,
            "order_created",
            f"Pesanan Baru {info['orderId']} dari {buyer_name}",
            f"Pesanan baru {info['orderId']} untuk {info['farmerName']} senilai Rp {int(info['totalAmount']):,} (~{info['weightKg']:g} kg) telah masuk dan menunggu konfirmasi.".replace(",", "."),
            info["farmerPhone"],
            "",
            info,
        )

    return build_app_state(conn, current_user)


@router.post("/orders/quick")
def create_quick_order(
    payload: QuickOrderRequest,
    background_tasks: BackgroundTasks,
    current_user=Depends(require_buyer),
    conn=Depends(get_db),
):
    buyer_id = current_user["user_id"]
    buyer_name = current_user.get("company_name") or current_user["user_name"]

    with conn.transaction():
        if current_user.get("verification_status") == "rejected":
            raise HTTPException(status_code=403, detail="Akun Anda ditolak oleh Admin.")

        row = conn.execute(
            """
            SELECT l.listing_id, l.company_id, l.product_name, l.product_unit,
                   l.listing_price, l.listing_min_order, l.listing_active,
                   l.moderation_status, l.auto_deduct_stock,
                   l.stock_qty, l.stock_reserved,
                   c.distance_km, c.company_name AS farmer_name, c.company_phone AS farmer_phone,
                   c.account_status, c.verification_status
            FROM listings l
            JOIN companies c ON c.company_id = l.company_id
            WHERE l.listing_id = %s
            FOR UPDATE OF l
            """,
            (payload.listing_id,),
        ).fetchone()
        _check_listing_available_for_buyer(row, payload.qty)

        subtotal = float(row["listing_price"]) * payload.qty
        weight_kg = calculate_order_weight_kg([{"qty": payload.qty, "unit": row["product_unit"]}])
        shipping_fee = calculate_shipping_fee(
            subtotal,
            int(row["distance_km"] or 18),
            payload.fulfillment_method,
            weight_kg,
        )
        sub_dec = money(subtotal)
        ship_dec = money(shipping_fee)
        tot_dec = sub_dec + ship_dec

        tempo_due_date = None
        if payload.payment_method == "tempo":
            tempo_due_date = _validate_tempo_eligibility(conn, buyer_id, float(tot_dec))

        del_date = (
            date.fromisoformat(payload.delivery_date)
            if payload.delivery_date
            else date.today() + timedelta(days=1)
        )
        pay_status = "tempo" if payload.payment_method == "tempo" else "belum_bayar"
        farmer_phone = row.get("farmer_phone") or ""
        farmer_name = row["farmer_name"]

        ord_row = conn.execute(
            """
            INSERT INTO orders (
                buyer_id, company_id, order_status, fulfillment_method, payment_method, payment_status,
                subtotal, shipping_fee, total_amount, delivery_date, time_slot,
                order_address, order_notes, tempo_due_date
            )
            VALUES (%s, %s, 'baru', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING order_id
            """,
            (
                buyer_id,
                row["company_id"],
                payload.fulfillment_method,
                payload.payment_method,
                pay_status,
                sub_dec,
                ship_dec,
                tot_dec,
                del_date,
                payload.time_slot,
                payload.address.strip(),
                payload.notes.strip(),
                tempo_due_date,
            ),
        ).fetchone()
        order_id = ord_row["order_id"]

        insert_order_items(conn, order_id, [{**row, "qty": payload.qty}])

    background_tasks.add_task(
        dispatch_outbound_notification,
        "order_created",
        f"Pesanan Cepat {order_id} dari {buyer_name}",
        f"Pesanan cepat {order_id} untuk {farmer_name} senilai Rp {int(tot_dec):,} menunggu konfirmasi.".replace(",", "."),
        farmer_phone,
        "",
        {"orderId": order_id},
    )

    return build_app_state(conn, current_user)


@router.post("/orders/{order_id}/reorder")
def reorder_existing(
    order_id: str,
    payload: ReorderRequest,
    background_tasks: BackgroundTasks,
    current_user=Depends(require_buyer),
    conn=Depends(get_db),
):
    buyer_id = current_user["user_id"]
    buyer_name = current_user.get("company_name") or current_user["user_name"]

    with conn.transaction():
        orig = conn.execute(
            """
            SELECT o.*, c.distance_km, c.company_name AS farmer_name, c.company_phone AS farmer_phone
            FROM orders o
            JOIN companies c ON c.company_id = o.company_id
            WHERE o.order_id = %s
            """,
            (order_id,),
        ).fetchone()
        if not orig:
            raise HTTPException(status_code=404, detail="Pesanan asal tidak ditemukan.")
        if orig["buyer_id"] != buyer_id:
            raise HTTPException(status_code=403, detail="Anda tidak berhak mengulang pesanan akun lain.")

        items = conn.execute(
            """
            SELECT oi.listing_id, oi.item_qty,
                   l.product_name, l.product_unit, l.listing_price, l.listing_active,
                   l.listing_min_order, l.moderation_status, l.auto_deduct_stock,
                   l.stock_qty, l.stock_reserved,
                   c.account_status, c.verification_status
            FROM order_items oi
            JOIN listings l ON l.listing_id = oi.listing_id
            JOIN companies c ON c.company_id = l.company_id
            WHERE oi.order_id = %s
            ORDER BY l.listing_id ASC
            FOR UPDATE OF l
            """,
            (order_id,),
        ).fetchall()

        if not items:
            raise HTTPException(status_code=400, detail="Pesanan asal tidak memiliki item.")

        for item in items:
            _check_listing_available_for_buyer(item, float(item["item_qty"]))

        method = payload.fulfillment_method or orig["fulfillment_method"]
        pay_method = payload.payment_method or orig["payment_method"]
        pay_status = "tempo" if pay_method == "tempo" else "belum_bayar"
        del_date = (
            date.fromisoformat(payload.delivery_date)
            if payload.delivery_date
            else date.today() + timedelta(days=1)
        )
        subtotal = sum(float(i["listing_price"]) * float(i["item_qty"]) for i in items)
        weight_kg = calculate_order_weight_kg(
            [{"qty": float(i["item_qty"]), "unit": i["product_unit"]} for i in items]
        )
        shipping_fee = calculate_shipping_fee(
            subtotal,
            int(orig["distance_km"] or 18),
            method,
            weight_kg,
        )
        sub_dec = money(subtotal)
        ship_dec = money(shipping_fee)
        tot_dec = sub_dec + ship_dec

        tempo_due_date = None
        if pay_method == "tempo":
            tempo_due_date = _validate_tempo_eligibility(conn, buyer_id, float(tot_dec))

        farmer_phone = orig.get("farmer_phone") or ""
        farmer_name = orig["farmer_name"]

        new_ord = conn.execute(
            """
            INSERT INTO orders (
                buyer_id, company_id, order_status, fulfillment_method, payment_method, payment_status,
                subtotal, shipping_fee, total_amount, delivery_date, time_slot,
                order_address, order_notes, tempo_due_date
            )
            VALUES (%s, %s, 'baru', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING order_id
            """,
            (
                buyer_id,
                orig["company_id"],
                method,
                pay_method,
                pay_status,
                sub_dec,
                ship_dec,
                tot_dec,
                del_date,
                payload.time_slot or orig["time_slot"],
                (payload.address or orig["order_address"]).strip(),
                (payload.notes if payload.notes is not None else orig["order_notes"]).strip(),
                tempo_due_date,
            ),
        ).fetchone()
        new_order_id = new_ord["order_id"]

        insert_order_items(
            conn,
            new_order_id,
            [{**item, "qty": float(item["item_qty"])} for item in items],
        )

    background_tasks.add_task(
        dispatch_outbound_notification,
        "order_created",
        f"Pesanan Ulang {new_order_id} dari {buyer_name}",
        f"Pesanan ulang {new_order_id} untuk {farmer_name} senilai Rp {int(tot_dec):,} masuk.".replace(",", "."),
        farmer_phone,
        "",
        {"orderId": new_order_id},
    )

    return build_app_state(conn, current_user)
