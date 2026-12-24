from collections import defaultdict, deque
from datetime import datetime, timezone
import hmac
import json
from pathlib import Path
import re
import time
from uuid import uuid4
from fastapi import APIRouter, BackgroundTasks, Depends, File, Header, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from urllib.parse import urlencode

from ..config import settings
from ..db import get_db
from ..schemas import (
    AdminClaimRequest,
    AdminLoginRequest,
    BuyerAddressCreate,
    BuyerProfileUpdate,
    ChangePasswordRequest,
    DemoLoginRequest,
    FarmerProfileUpdate,
    FarmerVerificationResubmitRequest,
    RegisterRequest,
)
from ..services.notification_service import dispatch_outbound_notification
from ..services.security import (
    PRIVATE_DOC_PREFIX,
    check_login_rate_limit,
    clear_login_failures,
    create_access_token,
    create_doc_access_token,
    decode_access_token,
    extract_bearer_token,
    get_client_ip,
    get_current_user,
    hash_password,
    record_admin_audit_log,
    record_login_failure,
    require_buyer,
    require_farmer,
    revoke_access_token,
    verify_doc_access_token,
    verify_password,
)
from ..services.state_builder import build_app_state

router = APIRouter(prefix="/api", tags=["auth-profile"])
EMAIL_RE = re.compile(r"^.+@.+\..+$")
NIK_RE = re.compile(r"^\d{16}$")
BANK_ACC_RE = re.compile(r"^\d{6,25}$")
ALLOWED_VERIF_EXTENSIONS = {".jpg": "jpeg", ".jpeg": "jpeg", ".png": "png", ".webp": "webp"}
MAX_VERIF_UPLOAD_BYTES = 3 * 1024 * 1024
_UPLOAD_RATE_WINDOW_SEC = 600
_UPLOAD_RATE_MAX = 18
_upload_rate_hits: dict[str, deque[float]] = defaultdict(deque)


def _detect_verif_image_format(header: bytes) -> str | None:
    if header.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return "webp"
    return None


@router.post("/auth/upload-verification")
async def upload_registration_verification_photo(
    request: Request,
    file: UploadFile = File(...),
):
    ip = get_client_ip(request) or "unknown"
    now = time.monotonic()
    hits = _upload_rate_hits[ip]
    while hits and (now - hits[0]) > _UPLOAD_RATE_WINDOW_SEC:
        hits.popleft()
    if len(hits) >= _UPLOAD_RATE_MAX:
        raise HTTPException(
            status_code=429,
            detail="Terlalu banyak unggahan foto verifikasi. Silakan coba beberapa menit lagi.",
        )

    ext = Path(file.filename or "").suffix.lower()
    expected_fmt = ALLOWED_VERIF_EXTENSIONS.get(ext)
    if not expected_fmt:
        raise HTTPException(status_code=400, detail="Format foto verifikasi harus JPG, JPEG, PNG, atau WEBP.")

    data = await file.read(MAX_VERIF_UPLOAD_BYTES + 1)
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="File foto verifikasi kosong.")
    if len(data) > MAX_VERIF_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="Ukuran file foto verifikasi maksimal 3 MB.")

    detected = _detect_verif_image_format(data[:32])
    if detected is None or detected != expected_fmt:
        raise HTTPException(
            status_code=400,
            detail="Isi berkas bukan gambar JPG, PNG, atau WEBP yang valid.",
        )

    filename = f"verif_{uuid4().hex}{ext}"
    private_root = settings.private_upload_path.resolve()
    target = (private_root / filename).resolve()
    if not target.is_relative_to(private_root):
        raise HTTPException(status_code=400, detail="Path penyimpanan file tidak valid.")

    target.write_bytes(data)
    hits.append(now)
    canonical_url = f"{PRIVATE_DOC_PREFIX}{filename}"
    preview_tok = create_doc_access_token(filename, "pre_reg", ttl_seconds=1800)
    preview_url = f"{canonical_url}?{urlencode({'doc_token': preview_tok})}"
    return {"url": canonical_url, "previewUrl": preview_url, "filename": filename}


@router.get("/auth/verification-docs/{filename}")
def get_private_verification_doc(
    filename: str,
    doc_token: str | None = Query(default=None),
    authorization: str | None = Header(default=None),
    conn=Depends(get_db),
):
    if not re.match(r"^[A-Za-z0-9_.-]+$", filename or ""):
        raise HTTPException(status_code=400, detail="Nama berkas dokumen tidak valid.")

    authorized = False
    if doc_token:
        verify_doc_access_token(doc_token, filename)
        authorized = True
    elif authorization:
        token = extract_bearer_token(authorization)
        claims = decode_access_token(token)
        role = claims.get("role")
        cid = claims.get("cid")
        if role == "admin":
            authorized = True
        elif role in ("petani", "petugas") and cid:
            comp = conn.execute(
                "SELECT verification_data FROM companies WHERE company_id = %s",
                (cid,),
            ).fetchone()
            vdata = (comp or {}).get("verification_data") or {}
            canonical = f"{PRIVATE_DOC_PREFIX}{filename}"
            if any(str(vdata.get(k) or "").split("?", 1)[0] == canonical for k in ("ktpPhotoUrl", "farmPhotoUrl", "supportingDocUrl")):
                authorized = True

    if not authorized:
        raise HTTPException(status_code=403, detail="Dokumen verifikasi bersifat privat. Hanya Admin atau pemilik akun yang dapat mengakses.")

    private_root = settings.private_upload_path.resolve()
    target = (private_root / filename).resolve()
    if not target.is_relative_to(private_root) or not target.exists():
        raise HTTPException(status_code=404, detail="Dokumen verifikasi tidak ditemukan.")
    return FileResponse(str(target))


def _normalize_email(raw: str) -> str:
    email = (raw or "").strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Format email tidak valid.")
    return email


@router.get("/state")
def get_state(current_user=Depends(get_current_user), conn=Depends(get_db)):
    return build_app_state(conn, current_user)


@router.get("/auth/demo-accounts")
def get_demo_accounts(conn=Depends(get_db)):
    rows = conn.execute(
        """
        SELECT u.user_id, u.user_name, u.user_email, u.user_role,
               c.company_name, COALESCE(c.verification_status, 'verified') AS verification_status
        FROM users u
        LEFT JOIN companies c ON c.company_id = u.company_id
        WHERE u.user_active = TRUE
          AND u.user_role IN ('petani', 'petugas', 'pembeli')
        ORDER BY u.user_role ASC, u.user_id ASC
        LIMIT 20
        """
    ).fetchall()
    return {
        "accounts": [
            {
                "userId": r["user_id"],
                "name": r["user_name"],
                "email": r["user_email"],
                "role": "petani" if r["user_role"] in ("petani", "petugas") else "buyer",
                "businessName": r["company_name"] or r["user_name"],
                "verificationStatus": r["verification_status"],
            }
            for r in rows
        ]
    }


@router.get("/auth/admin/bootstrap-status")
def get_admin_bootstrap_status(conn=Depends(get_db)):
    env_configured = bool((settings.admin_email or "").strip() and (settings.admin_passcode or "").strip())
    existing = conn.execute(
        "SELECT 1 FROM users WHERE user_role = 'admin' AND user_active = TRUE LIMIT 1"
    ).fetchone()
    return {
        "configured": env_configured or bool(existing),
        "bootstrapRequired": (not env_configured) and (existing is None),
    }


@router.post("/auth/admin/claim")
def claim_initial_admin(payload: AdminClaimRequest, request: Request, conn=Depends(get_db)):
    env_configured = bool((settings.admin_email or "").strip() and (settings.admin_passcode or "").strip())
    if env_configured:
        raise HTTPException(
            status_code=409,
            detail="Akun Admin sudah dikonfigurasi melalui variabel lingkungan server (.env).",
        )

    email = _normalize_email(payload.email)
    pw_hash = hash_password(payload.password)

    with conn.transaction():
        dup = conn.execute(
            "SELECT user_id FROM users WHERE user_email = %s",
            (email,),
        ).fetchone()
        if dup:
            raise HTTPException(status_code=409, detail="Email tersebut sudah digunakan oleh akun lain.")

        admin_row = conn.execute(
            """
            INSERT INTO users (company_id, user_name, user_email, user_password, user_role)
            SELECT NULL, %s, %s, %s, 'admin'
            WHERE NOT EXISTS (SELECT 1 FROM users WHERE user_role = 'admin')
            RETURNING user_id, company_id, user_name, user_email, user_role, user_active
            """,
            (payload.name.strip(), email, pw_hash),
        ).fetchone()

        if not admin_row:
            raise HTTPException(
                status_code=409,
                detail="Akun Admin sudah aktif. Gunakan formulir masuk Admin biasa.",
            )

        record_admin_audit_log(
            conn,
            admin_row,
            "ADMIN_BOOTSTRAP_CLAIM",
            "user",
            admin_row["user_id"],
            f"Aktivasi perdana akun Admin platform ({email})",
            before_value={},
            after_value={"email": email, "role": "admin"},
            ip_address=get_client_ip(request),
        )

    token = create_access_token(admin_row["user_id"], "admin", None)
    return {"token": token, "state": build_app_state(conn, admin_row)}


@router.post("/auth/admin/login")
def admin_login(payload: AdminLoginRequest, request: Request, conn=Depends(get_db)):
    email = _normalize_email(payload.email)
    ip = get_client_ip(request)
    check_login_rate_limit(ip, email)
    env_email = (settings.admin_email or "").strip().lower()
    env_pass = (settings.admin_passcode or "").strip()

    user_row = None

    if env_email and env_pass:
        email_ok = hmac.compare_digest(email, env_email)
        pass_ok = hmac.compare_digest(payload.password, env_pass)
        if email_ok and pass_ok:
            with conn.transaction():
                user_row = conn.execute(
                    "SELECT * FROM users WHERE user_email = %s AND user_role = 'admin'",
                    (email,),
                ).fetchone()
                if not user_row:
                    user_row = conn.execute(
                        """
                        INSERT INTO users (company_id, user_name, user_email, user_password, user_role)
                        VALUES (NULL, 'Admin Pengawas Platform', %s, %s, 'admin')
                        RETURNING *
                        """,
                        (email, hash_password(payload.password)),
                    ).fetchone()
                elif not user_row["user_active"]:
                    raise HTTPException(status_code=403, detail="Akun Admin sedang dinonaktifkan.")
        elif email_ok and not pass_ok:
            record_login_failure(ip, email)
            raise HTTPException(status_code=401, detail="Email atau kata sandi Admin tidak sesuai.")

    if user_row is None:
        candidate = conn.execute(
            "SELECT * FROM users WHERE user_email = %s AND user_role = 'admin'",
            (email,),
        ).fetchone()
        if not candidate or not candidate["user_active"]:
            record_login_failure(ip, email)
            raise HTTPException(status_code=401, detail="Email atau kata sandi Admin tidak sesuai.")
        if not verify_password(payload.password, candidate["user_password"]):
            record_login_failure(ip, email)
            raise HTTPException(status_code=401, detail="Email atau kata sandi Admin tidak sesuai.")
        user_row = candidate

    clear_login_failures(ip, email)
    token = create_access_token(user_row["user_id"], "admin", None)
    return {"token": token, "state": build_app_state(conn, user_row)}


@router.post("/auth/login")
def login(payload: DemoLoginRequest, request: Request, conn=Depends(get_db)):
    email = _normalize_email(payload.email)
    ip = get_client_ip(request)
    check_login_rate_limit(ip, email)
    user = conn.execute(
        """
        SELECT u.*, c.company_name
        FROM users u
        LEFT JOIN companies c ON c.company_id = u.company_id
        WHERE u.user_email = %s
        """,
        (email,),
    ).fetchone()

    if not user or not user["user_active"]:
        record_login_failure(ip, email)
        raise HTTPException(status_code=401, detail="Email atau kata sandi tidak valid.")

    if user["user_role"] == "admin":
        raise HTTPException(
            status_code=403,
            detail="Akun Admin wajib masuk melalui tab Masuk Admin.",
        )

    if not verify_password(payload.password, user["user_password"]):
        record_login_failure(ip, email)
        raise HTTPException(status_code=401, detail="Email atau kata sandi tidak valid.")

    actual_role = "petani" if user["user_role"] in ("petani", "petugas") else "buyer"
    if payload.role and payload.role != actual_role:
        expected_label = "Petani Mitra" if actual_role == "petani" else "Pembeli Bisnis"
        raise HTTPException(
            status_code=403,
            detail=f"Akun ini terdaftar sebagai {expected_label}. Pilih tab peran yang sesuai.",
        )

    clear_login_failures(ip, email)

    if actual_role == "petani" and payload.location and payload.location.strip():
        loc = payload.location.strip()
        with conn.transaction():
            conn.execute(
                """
                UPDATE companies
                SET company_address = %s,
                    city = %s
                WHERE company_id = %s
                """,
                (loc, loc.split(",")[-1].strip() or "Bandung", user["company_id"]),
            )

    token = create_access_token(user["user_id"], user["user_role"], user.get("company_id"))
    return {"token": token, "state": build_app_state(conn, user)}


@router.post("/auth/register")
def register_account(
    payload: RegisterRequest,
    background_tasks: BackgroundTasks,
    conn=Depends(get_db),
):
    email = _normalize_email(payload.email)
    existing = conn.execute(
        "SELECT user_id FROM users WHERE user_email = %s",
        (email,),
    ).fetchone()
    if existing:
        raise HTTPException(status_code=409, detail="Email sudah terdaftar. Silakan masuk atau gunakan email lain.")

    phone_clean = payload.phone.strip()
    phone_digits = re.sub(r"\D", "", phone_clean)
    if len(phone_digits) < 9:
        raise HTTPException(status_code=400, detail="Nomor telepon / WhatsApp wajib diisi minimal 9 digit angka.")

    location_clean = payload.location.strip()
    is_farmer = payload.role == "petani"
    verification_data: dict[str, object] = {}
    farm_category = payload.farm_category.strip() or "Pertanian Organik"
    distance_km = 0
    main_commodities = ""
    receiving_hours = "06:00 - 10:00 WIB"

    if is_farmer:
        if len(location_clean) < 8:
            raise HTTPException(
                status_code=400,
                detail="Alamat lengkap kebun (desa/kecamatan/kota) wajib diisi minimal 8 karakter.",
            )
        nik_digits = re.sub(r"\D", "", payload.nik or "")
        if not NIK_RE.match(nik_digits):
            raise HTTPException(
                status_code=400,
                detail="NIK KTP penanggung jawab wajib terdiri dari 16 digit angka.",
            )
        dup_nik = conn.execute(
            """
            SELECT company_id FROM companies
            WHERE company_type = 'petani'
              AND verification_data->>'nik' = %s
            LIMIT 1
            """,
            (nik_digits,),
        ).fetchone()
        if dup_nik:
            raise HTTPException(
                status_code=409,
                detail="NIK KTP tersebut sudah terdaftar pada kebun lain. Satu NIK hanya dapat digunakan untuk satu akun mitra kebun.",
            )
        if payload.distance_km is None or payload.distance_km < 1:
            raise HTTPException(
                status_code=400,
                detail="Estimasi jarak kebun ke pusat kota (km) wajib diisi minimal 1 km.",
            )
        distance_km = int(payload.distance_km)

        land_area = payload.land_area.strip()
        if len(land_area) < 2:
            raise HTTPException(status_code=400, detail="Luas lahan / area tanam wajib diisi.")

        land_ownership = payload.land_ownership.strip()
        if len(land_ownership) < 3:
            raise HTTPException(status_code=400, detail="Status kepemilikan lahan wajib dipilih.")

        main_commodities = payload.main_commodities.strip()
        if len(main_commodities) < 3:
            raise HTTPException(status_code=400, detail="Komoditas utama yang dijual wajib diisi.")

        weekly_capacity = payload.weekly_capacity.strip()
        if len(weekly_capacity) < 2:
            raise HTTPException(status_code=400, detail="Estimasi kapasitas panen per minggu wajib diisi.")

        receiving_hours = payload.receiving_hours.strip() or "06:00 - 16:00 WIB"

        bank_name = payload.bank_name.strip()
        bank_acc_digits = re.sub(r"\D", "", payload.bank_account_number or "")
        bank_holder = payload.bank_account_holder.strip()
        if len(bank_name) < 2:
            raise HTTPException(status_code=400, detail="Nama bank untuk pencairan dana wajib diisi.")
        if not BANK_ACC_RE.match(bank_acc_digits):
            raise HTTPException(status_code=400, detail="Nomor rekening bank wajib 6 hingga 25 digit angka.")
        if len(bank_holder) < 2:
            raise HTTPException(status_code=400, detail="Nama pemilik rekening bank wajib diisi.")

        ktp_url = payload.ktp_photo_url.strip()
        farm_url = payload.farm_photo_url.strip()
        supporting_url = payload.supporting_doc_url.strip()
        if not (ktp_url.startswith(PRIVATE_DOC_PREFIX) or ktp_url.startswith("/uploads/")):
            raise HTTPException(status_code=400, detail="Foto KTP penanggung jawab wajib diunggah.")
        if not (farm_url.startswith(PRIVATE_DOC_PREFIX) or farm_url.startswith("/uploads/")):
            raise HTTPException(status_code=400, detail="Foto lahan / kebun asli wajib diunggah.")
        if not payload.agreement_accepted:
            raise HTTPException(
                status_code=400,
                detail="Anda wajib menyetujui pernyataan kebenaran data dan bersedia ditinjau oleh Admin.",
            )

        verification_data = {
            "nik": nik_digits,
            "farmCategory": farm_category,
            "landArea": land_area,
            "landOwnership": land_ownership,
            "weeklyCapacity": weekly_capacity,
            "registrationNumber": payload.registration_number.strip(),
            "bankName": bank_name,
            "bankAccountNumber": bank_acc_digits,
            "bankAccountHolder": bank_holder,
            "ktpPhotoUrl": ktp_url,
            "farmPhotoUrl": farm_url,
            "supportingDocUrl": supporting_url,
            "agreementAccepted": True,
            "submittedAt": datetime.now(timezone.utc).isoformat(),
        }

    pw_hash = hash_password(payload.password)

    with conn.transaction():
        company_type = "petani" if is_farmer else "perusahaan"
        category = farm_category if is_farmer else payload.business_type
        city = location_clean.split(",")[-1].strip() or "Bandung"
        verification_note = (
            "Pendaftaran mitra kebun baru dengan berkas verifikasi lengkap — menunggu tinjauan Admin sebelum produk tampil ke pembeli."
            if is_farmer
            else "Pendaftaran buyer B2B baru — fasilitas Tempo 14 Hari menunggu verifikasi Admin."
        )

        company_row = conn.execute(
            """
            INSERT INTO companies (
                company_name, company_type, business_category, owner_name, company_phone,
                company_address, city, distance_km, main_commodities, receiving_hours,
                verification_status, verification_note, verification_data, tempo_limit
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'pending', %s, %s::jsonb, 0)
            RETURNING company_id
            """,
            (
                payload.business_name.strip(),
                company_type,
                category,
                payload.name.strip(),
                phone_clean,
                location_clean,
                city,
                distance_km,
                main_commodities,
                receiving_hours,
                verification_note,
                json.dumps(verification_data),
            ),
        ).fetchone()
        company_id = company_row["company_id"]

        user_role_db = "petani" if is_farmer else "pembeli"
        user_row = conn.execute(
            """
            INSERT INTO users (company_id, user_name, user_email, user_password, user_role)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING user_id, company_id, user_name, user_email, user_role, user_active
            """,
            (company_id, payload.name.strip(), email, pw_hash, user_role_db),
        ).fetchone()
        user_id = user_row["user_id"]

        if not is_farmer:
            conn.execute(
                """
                INSERT INTO buyer_addresses (buyer_user_id, address_text, is_default, sort_order)
                VALUES (%s, %s, TRUE, 1)
                """,
                (user_id, location_clean),
            )

    background_tasks.add_task(
        dispatch_outbound_notification,
        "partner_registered",
        f"Pendaftaran Mitra Baru: {payload.business_name.strip()}",
        f"{'Kebun Petani' if is_farmer else 'Buyer B2B'} baru mendaftar ({email}, {location_clean}) dan menunggu verifikasi Admin.",
        phone_clean,
        email,
        {"companyId": company_id, "role": payload.role},
    )

    token = create_access_token(user_id, user_role_db, company_id)
    return {"token": token, "state": build_app_state(conn, user_row)}


@router.post("/auth/logout")
def logout(authorization: str | None = Header(default=None)):
    if authorization:
        scheme, _, creds = authorization.partition(" ")
        if scheme.lower() == "bearer" and creds.strip():
            revoke_access_token(creds.strip())
    return {"ok": True}


@router.post("/auth/change-password")
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_user=Depends(get_current_user),
    conn=Depends(get_db),
):
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=400, detail="Kata sandi baru harus berbeda dari kata sandi saat ini.")

    user_row = conn.execute(
        "SELECT user_id, user_email, user_role, user_password FROM users WHERE user_id = %s",
        (current_user["user_id"],),
    ).fetchone()
    if not user_row or not verify_password(payload.current_password, user_row["user_password"]):
        raise HTTPException(status_code=400, detail="Kata sandi saat ini tidak sesuai.")

    new_hash = hash_password(payload.new_password)
    with conn.transaction():
        conn.execute(
            "UPDATE users SET user_password = %s WHERE user_id = %s",
            (new_hash, current_user["user_id"]),
        )
        if user_row["user_role"] == "admin":
            record_admin_audit_log(
                conn,
                current_user,
                "ADMIN_PASSWORD_CHANGED",
                "user",
                current_user["user_id"],
                f"Admin {user_row['user_email']} mengganti kata sandi akun",
                before_value={},
                after_value={"passwordChanged": True},
                ip_address=get_client_ip(request),
            )
    return {"ok": True, "message": "Kata sandi berhasil diperbarui."}


@router.put("/profile/farmer/resubmit-verification")
def resubmit_farmer_verification(
    payload: FarmerVerificationResubmitRequest,
    background_tasks: BackgroundTasks,
    current_user=Depends(require_farmer),
    conn=Depends(get_db),
):
    company_id = current_user["company_id"]
    phone_clean = payload.phone.strip()
    if len(re.sub(r"\D", "", phone_clean)) < 9:
        raise HTTPException(status_code=400, detail="Nomor telepon / WhatsApp wajib minimal 9 digit angka.")

    nik_digits = re.sub(r"\D", "", payload.nik or "")
    if not NIK_RE.match(nik_digits):
        raise HTTPException(status_code=400, detail="NIK KTP penanggung jawab wajib terdiri dari 16 digit angka.")

    bank_acc_digits = re.sub(r"\D", "", payload.bank_account_number or "")
    if not BANK_ACC_RE.match(bank_acc_digits):
        raise HTTPException(status_code=400, detail="Nomor rekening bank wajib 6 hingga 25 digit angka.")

    ktp_url = payload.ktp_photo_url.strip()
    farm_url = payload.farm_photo_url.strip()
    supporting_url = payload.supporting_doc_url.strip()
    valid_prefixes = (PRIVATE_DOC_PREFIX, "/uploads/", "assets/")
    if not ktp_url.startswith(valid_prefixes):
        raise HTTPException(status_code=400, detail="Foto KTP penanggung jawab wajib diunggah.")
    if not farm_url.startswith(valid_prefixes):
        raise HTTPException(status_code=400, detail="Foto lahan / kebun asli wajib diunggah.")
    if not payload.agreement_accepted:
        raise HTTPException(status_code=400, detail="Anda wajib menyetujui pernyataan kebenaran data.")

    dup_nik = conn.execute(
        """
        SELECT company_id FROM companies
        WHERE company_type = 'petani'
          AND company_id <> %s
          AND verification_data->>'nik' = %s
        LIMIT 1
        """,
        (company_id, nik_digits),
    ).fetchone()
    if dup_nik:
        raise HTTPException(status_code=409, detail="NIK KTP tersebut sudah digunakan pada akun kebun lain.")

    location_clean = payload.location.strip()
    city = location_clean.split(",")[-1].strip() or "Bandung"
    farm_category = payload.farm_category.strip() or "Pertanian Organik"
    verification_data = {
        "nik": nik_digits,
        "farmCategory": farm_category,
        "landArea": payload.land_area.strip(),
        "landOwnership": payload.land_ownership.strip(),
        "weeklyCapacity": payload.weekly_capacity.strip(),
        "registrationNumber": payload.registration_number.strip(),
        "bankName": payload.bank_name.strip(),
        "bankAccountNumber": bank_acc_digits,
        "bankAccountHolder": payload.bank_account_holder.strip(),
        "ktpPhotoUrl": ktp_url,
        "farmPhotoUrl": farm_url,
        "supportingDocUrl": supporting_url,
        "agreementAccepted": True,
        "submittedAt": datetime.now(timezone.utc).isoformat(),
        "resubmitted": True,
    }

    with conn.transaction():
        comp = conn.execute(
            "SELECT verification_status FROM companies WHERE company_id = %s FOR UPDATE",
            (company_id,),
        ).fetchone()
        if not comp:
            raise HTTPException(status_code=404, detail="Data kebun tidak ditemukan.")
        if comp["verification_status"] == "verified":
            raise HTTPException(status_code=400, detail="Kebun Anda sudah terverifikasi. Gunakan Edit Profil Kebun.")

        conn.execute(
            "UPDATE users SET user_name = %s WHERE user_id = %s",
            (payload.name.strip(), current_user["user_id"]),
        )
        conn.execute(
            """
            UPDATE companies
            SET company_name = %s,
                business_category = %s,
                owner_name = %s,
                company_phone = %s,
                company_address = %s,
                city = %s,
                distance_km = %s,
                main_commodities = %s,
                receiving_hours = %s,
                verification_status = 'pending',
                verification_note = 'Perbaikan berkas verifikasi diajukan ulang oleh petani - menunggu tinjauan Admin.',
                verification_data = %s::jsonb
            WHERE company_id = %s
            """,
            (
                payload.business_name.strip(),
                farm_category,
                payload.name.strip(),
                phone_clean,
                location_clean,
                city,
                int(payload.distance_km),
                payload.main_commodities.strip(),
                payload.receiving_hours.strip() or "06:00 - 16:00 WIB",
                json.dumps(verification_data),
                company_id,
            ),
        )

    background_tasks.add_task(
        dispatch_outbound_notification,
        "partner_resubmitted",
        f"Pengajuan Ulang Verifikasi: {payload.business_name.strip()}",
        f"Mitra kebun {payload.business_name.strip()} ({current_user['user_email']}) mengirim ulang berkas verifikasi untuk ditinjau Admin.",
        phone_clean,
        current_user["user_email"],
        {"companyId": company_id},
    )

    return build_app_state(conn, current_user)


@router.put("/profile/farmer")
def update_farmer_profile(
    payload: FarmerProfileUpdate,
    current_user=Depends(require_farmer),
    conn=Depends(get_db),
):
    company_id = current_user["company_id"]
    with conn.transaction():
        conn.execute(
            "UPDATE users SET user_name = %s WHERE user_id = %s",
            (payload.name.strip(), current_user["user_id"]),
        )
        conn.execute(
            """
            UPDATE companies
            SET company_name = %s,
                owner_name = %s,
                company_address = %s,
                city = %s,
                main_commodities = %s,
                company_phone = %s
            WHERE company_id = %s
            """,
            (
                payload.farm_name.strip(),
                payload.name.strip(),
                payload.location.strip(),
                payload.location.split(",")[-1].strip() or "Bandung",
                payload.main_commodities.strip(),
                payload.phone.strip(),
                company_id,
            ),
        )
    return build_app_state(conn, current_user)


@router.put("/profile/buyer")
def update_buyer_profile(
    payload: BuyerProfileUpdate,
    current_user=Depends(require_buyer),
    conn=Depends(get_db),
):
    with conn.transaction():
        conn.execute(
            "UPDATE users SET user_name = %s WHERE user_id = %s",
            (payload.business_name.strip(), current_user["user_id"]),
        )
        if current_user.get("company_id"):
            conn.execute(
                """
                UPDATE companies
                SET company_name = %s,
                    business_category = %s,
                    city = %s,
                    receiving_hours = %s,
                    company_phone = %s
                WHERE company_id = %s
                """,
                (
                    payload.business_name.strip(),
                    payload.business_type.strip(),
                    payload.city.strip(),
                    payload.receiving_hours.strip(),
                    payload.phone.strip(),
                    current_user["company_id"],
                ),
            )
    return build_app_state(conn, current_user)


@router.post("/profile/buyer/addresses")
def add_buyer_address(
    payload: BuyerAddressCreate,
    current_user=Depends(require_buyer),
    conn=Depends(get_db),
):
    buyer_id = current_user["user_id"]
    with conn.transaction():
        existing_cnt = int(
            conn.execute(
                "SELECT COUNT(*) AS cnt FROM buyer_addresses WHERE buyer_user_id = %s",
                (buyer_id,),
            ).fetchone()["cnt"]
        )
        make_default = payload.make_default or existing_cnt == 0
        if make_default:
            conn.execute(
                "UPDATE buyer_addresses SET is_default = FALSE WHERE buyer_user_id = %s AND is_default = TRUE",
                (buyer_id,),
            )
        conn.execute(
            """
            INSERT INTO buyer_addresses (buyer_user_id, address_text, is_default, sort_order)
            VALUES (%s, %s, %s, %s)
            """,
            (buyer_id, payload.address.strip(), make_default, existing_cnt + 1),
        )
    return build_app_state(conn, current_user)


@router.put("/profile/buyer/addresses/{address_id}/default")
def set_default_buyer_address(
    address_id: str,
    current_user=Depends(require_buyer),
    conn=Depends(get_db),
):
    buyer_id = current_user["user_id"]
    with conn.transaction():
        row = conn.execute(
            "SELECT address_id FROM buyer_addresses WHERE address_id = %s AND buyer_user_id = %s",
            (address_id, buyer_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Alamat tidak ditemukan.")
        conn.execute(
            "UPDATE buyer_addresses SET is_default = FALSE WHERE buyer_user_id = %s AND is_default = TRUE",
            (buyer_id,),
        )
        conn.execute(
            "UPDATE buyer_addresses SET is_default = TRUE WHERE address_id = %s AND buyer_user_id = %s",
            (address_id, buyer_id),
        )
    return build_app_state(conn, current_user)


@router.delete("/profile/buyer/addresses/{address_id}")
def delete_buyer_address(
    address_id: str,
    current_user=Depends(require_buyer),
    conn=Depends(get_db),
):
    buyer_id = current_user["user_id"]
    with conn.transaction():
        row = conn.execute(
            "SELECT address_id FROM buyer_addresses WHERE address_id = %s AND buyer_user_id = %s",
            (address_id, buyer_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Alamat tidak ditemukan.")
        conn.execute(
            "DELETE FROM buyer_addresses WHERE address_id = %s AND buyer_user_id = %s",
            (address_id, buyer_id),
        )
        remaining = conn.execute(
            "SELECT address_id, is_default FROM buyer_addresses WHERE buyer_user_id = %s ORDER BY address_id ASC",
            (buyer_id,),
        ).fetchall()
        if remaining and not any(r["is_default"] for r in remaining):
            conn.execute(
                "UPDATE buyer_addresses SET is_default = TRUE WHERE address_id = %s",
                (remaining[0]["address_id"],),
            )
    return build_app_state(conn, current_user)
