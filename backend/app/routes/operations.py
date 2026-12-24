import csv
import io
from datetime import date
from pathlib import Path
from uuid import uuid4
from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile

from ..config import settings
from ..db import get_db
from ..schemas import TransactionCreateRequest
from ..services.order_logic import money
from ..services.security import get_current_user, require_farmer
from ..services.state_builder import build_app_state
from ..services.weather_service import fetch_live_open_meteo_weather

router = APIRouter(prefix="/api", tags=["operations"])

ALLOWED_EXTENSIONS = {".jpg": "jpeg", ".jpeg": "jpeg", ".png": "png", ".webp": "webp"}
MAX_UPLOAD_BYTES = 3 * 1024 * 1024  # 3 MB


def _safe_csv_cell(val: object) -> str:
    text = str(val if val is not None else "")
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


def _detect_image_format(header: bytes) -> str | None:
    if header.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return "webp"
    return None


@router.get("/sync/heartbeat")
def sync_heartbeat(current_user=Depends(get_current_user), conn=Depends(get_db)):
    row = conn.execute(
        """
        SELECT
            COALESCE((SELECT MAX(updated_at)::text FROM orders), '') AS last_order,
            (SELECT COUNT(*) FROM orders) AS order_cnt,
            (SELECT COUNT(*) FROM order_reviews) AS review_cnt,
            (SELECT COUNT(*) FROM order_complaints) AS complaint_cnt,
            (SELECT COUNT(*) FROM admin_audit_logs) AS audit_cnt,
            COALESCE((SELECT MAX(updated_at)::text FROM listings), '') AS last_listing,
            COALESCE((SELECT MAX(updated_at)::text FROM companies), '') AS last_company
        """
    ).fetchone()
    fingerprint = "|".join(
        [
            str(row["last_order"]),
            str(row["order_cnt"]),
            str(row["review_cnt"]),
            str(row["complaint_cnt"]),
            str(row["audit_cnt"]),
            str(row["last_listing"]),
            str(row["last_company"]),
        ]
    )
    return {"fingerprint": fingerprint}


@router.get("/weather/live")
def get_live_weather(
    location: str = Query(default="Pangalengan, Bandung", max_length=150),
    force: bool = Query(default=False),
    current_user=Depends(get_current_user),
):
    try:
        return fetch_live_open_meteo_weather(location, force_refresh=force)
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Gagal mengambil data cuaca live untuk '{location}': {exc}",
        ) from exc


@router.get("/transactions/export-csv")
def export_transactions_csv(current_user=Depends(require_farmer), conn=Depends(get_db)):
    company_id = current_user["company_id"]
    rows = conn.execute(
        "SELECT tx_date, tx_category, tx_type, tx_amount, linked_ref, tx_note FROM transactions WHERE company_id = %s ORDER BY tx_date DESC, created_at DESC",
        (company_id,),
    ).fetchall()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Tanggal", "Kategori", "Tipe", "Nominal (Rp)", "Referensi", "Keterangan"])
    for r in rows:
        writer.writerow(
            [
                r["tx_date"].isoformat(),
                _safe_csv_cell(r["tx_category"]),
                "Pemasukan" if r["tx_type"] == "income" else "Pengeluaran",
                int(float(r["tx_amount"] or 0)),
                _safe_csv_cell(r.get("linked_ref") or "-"),
                _safe_csv_cell(r.get("tx_note") or ""),
            ]
        )
    return Response(
        content=buf.getvalue().encode("utf-8-sig"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="buku-kas-kebun.csv"'},
    )


@router.post("/transactions")
def create_transaction(
    payload: TransactionCreateRequest,
    current_user=Depends(require_farmer),
    conn=Depends(get_db),
):
    company_id = current_user["company_id"]
    with conn.transaction():
        conn.execute(
            """
            INSERT INTO transactions (
                company_id, tx_type, tx_category, tx_amount, tx_date, linked_ref, tx_note, is_auto_from_order
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, FALSE)
            """,
            (
                company_id,
                payload.type,
                payload.category.strip(),
                money(payload.amount),
                date.fromisoformat(payload.date),
                payload.linked_ref.strip() if payload.linked_ref else None,
                payload.note.strip(),
            ),
        )
    return build_app_state(conn, current_user)


@router.put("/transactions/{tx_id}")
def update_transaction(
    tx_id: str,
    payload: TransactionCreateRequest,
    current_user=Depends(require_farmer),
    conn=Depends(get_db),
):
    company_id = current_user["company_id"]
    with conn.transaction():
        row = conn.execute(
            "SELECT tx_id, company_id, is_auto_from_order FROM transactions WHERE tx_id = %s",
            (tx_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Catatan transaksi tidak ditemukan.")
        if row["company_id"] != company_id:
            raise HTTPException(status_code=403, detail="Anda tidak berhak mengubah transaksi kebun lain.")
        if row["is_auto_from_order"]:
            raise HTTPException(status_code=400, detail="Transaksi otomatis pesanan tidak dapat diubah manual.")

        conn.execute(
            """
            UPDATE transactions
            SET tx_type = %s,
                tx_category = %s,
                tx_amount = %s,
                tx_date = %s,
                linked_ref = %s,
                tx_note = %s
            WHERE tx_id = %s AND company_id = %s
            """,
            (
                payload.type,
                payload.category.strip(),
                money(payload.amount),
                date.fromisoformat(payload.date),
                payload.linked_ref.strip() if payload.linked_ref else None,
                payload.note.strip(),
                tx_id,
                company_id,
            ),
        )
    return build_app_state(conn, current_user)


@router.delete("/transactions/{tx_id}")
def delete_transaction(
    tx_id: str,
    current_user=Depends(require_farmer),
    conn=Depends(get_db),
):
    company_id = current_user["company_id"]
    with conn.transaction():
        row = conn.execute(
            "SELECT tx_id, company_id, is_auto_from_order FROM transactions WHERE tx_id = %s",
            (tx_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Catatan transaksi tidak ditemukan.")
        if row["company_id"] != company_id:
            raise HTTPException(status_code=403, detail="Anda tidak berhak menghapus transaksi kebun lain.")
        if row["is_auto_from_order"]:
            raise HTTPException(status_code=400, detail="Transaksi otomatis pesanan tidak dapat dihapus.")
        conn.execute("DELETE FROM transactions WHERE tx_id = %s AND company_id = %s", (tx_id, company_id))
    return build_app_state(conn, current_user)


@router.post("/upload")
async def upload_photo(
    file: UploadFile = File(...),
    current_user=Depends(get_current_user),
):
    ext = Path(file.filename or "").suffix.lower()
    expected_fmt = ALLOWED_EXTENSIONS.get(ext)
    if not expected_fmt:
        raise HTTPException(status_code=400, detail="Format foto harus JPG, JPEG, PNG, atau WEBP.")

    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="File foto kosong.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="Ukuran file foto maksimal 3 MB.")

    detected = _detect_image_format(data[:32])
    if detected is None or detected != expected_fmt:
        raise HTTPException(
            status_code=400,
            detail="Isi berkas tidak cocok dengan tanda tangan gambar JPG, PNG, atau WEBP yang valid.",
        )

    filename = f"{uuid4().hex}{ext}"
    upload_root = settings.upload_path.resolve()
    target = (upload_root / filename).resolve()
    if not target.is_relative_to(upload_root):
        raise HTTPException(status_code=400, detail="Path penyimpanan file tidak valid.")

    target.write_bytes(data)
    return {"url": f"/uploads/{filename}", "filename": filename}
