from __future__ import annotations

import base64
from collections import defaultdict, deque
import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from typing import Any
from urllib.parse import urlencode

from fastapi import Depends, Header, HTTPException, Request

from ..config import settings
from ..db import get_db

_SEC_LOCK = threading.Lock()
_REVOKED_JTIS: dict[str, int] = {}
_LOGIN_FAILURES: dict[str, deque[float]] = defaultdict(deque)
_LOGIN_RATE_WINDOW_SEC = 600
_LOGIN_RATE_MAX_FAILS = 8
PRIVATE_DOC_PREFIX = "/api/auth/verification-docs/"


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    n, r, p = 16384, 8, 1
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=n, r=r, p=p, dklen=32)
    return f"scrypt${n}${r}${p}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    if not password or not stored_hash:
        return False
    parts = stored_hash.split("$")
    if len(parts) != 6 or parts[0] != "scrypt":
        return False
    try:
        n = int(parts[1])
        r = int(parts[2])
        p = int(parts[3])
        salt = bytes.fromhex(parts[4])
        expected = bytes.fromhex(parts[5])
        dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=n, r=r, p=p, dklen=len(expected))
        return hmac.compare_digest(dk, expected)
    except Exception:
        return False


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(val: str) -> bytes:
    padding = "=" * (-len(val) % 4)
    return base64.urlsafe_b64decode(val + padding)


def create_access_token(user_id: str, role: str, company_id: str | None) -> str:
    now = int(time.time())
    payload = {
        "jti": secrets.token_hex(12),
        "sub": user_id,
        "role": role,
        "cid": company_id,
        "iat": now,
        "exp": now + int(settings.session_ttl_seconds),
    }
    raw_payload = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    payload_b64 = _b64url_encode(raw_payload)
    sig = hmac.new(
        settings.effective_session_secret.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def _prune_revoked_jtis(now: int) -> None:
    expired = [jti for jti, exp in _REVOKED_JTIS.items() if exp < now]
    for jti in expired:
        _REVOKED_JTIS.pop(jti, None)


def revoke_access_token(token: str) -> None:
    try:
        claims = decode_access_token(token)
    except HTTPException:
        return
    jti = str(claims.get("jti") or "").strip()
    exp = int(claims.get("exp", 0))
    if not jti:
        return
    now = int(time.time())
    with _SEC_LOCK:
        _prune_revoked_jtis(now)
        _REVOKED_JTIS[jti] = max(exp, now + 60)


def decode_access_token(token: str) -> dict[str, Any]:
    try:
        payload_b64, sig_b64 = token.split(".", 1)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="Format token sesi tidak valid.") from exc

    expected_sig = hmac.new(
        settings.effective_session_secret.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    try:
        actual_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(actual_sig, expected_sig):
            raise HTTPException(status_code=401, detail="Tanda tangan token sesi tidak valid.")
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Token sesi rusak atau tidak valid.") from exc

    now = int(time.time())
    if int(payload.get("exp", 0)) < now:
        raise HTTPException(status_code=401, detail="Sesi login telah berakhir. Silakan masuk ulang.")

    jti = str(payload.get("jti") or "").strip()
    if jti:
        with _SEC_LOCK:
            _prune_revoked_jtis(now)
            if jti in _REVOKED_JTIS:
                raise HTTPException(status_code=401, detail="Sesi login telah keluar. Silakan masuk kembali.")

    return payload


def check_login_rate_limit(ip: str, email: str) -> None:
    key = f"{ip or 'unknown'}|{(email or '').strip().lower()}"
    now = time.monotonic()
    with _SEC_LOCK:
        hits = _LOGIN_FAILURES[key]
        while hits and (now - hits[0]) > _LOGIN_RATE_WINDOW_SEC:
            hits.popleft()
        if len(hits) >= _LOGIN_RATE_MAX_FAILS:
            raise HTTPException(
                status_code=429,
                detail="Terlalu banyak percobaan login gagal. Silakan tunggu beberapa menit sebelum mencoba lagi.",
            )


def record_login_failure(ip: str, email: str) -> None:
    key = f"{ip or 'unknown'}|{(email or '').strip().lower()}"
    now = time.monotonic()
    with _SEC_LOCK:
        hits = _LOGIN_FAILURES[key]
        while hits and (now - hits[0]) > _LOGIN_RATE_WINDOW_SEC:
            hits.popleft()
        hits.append(now)


def clear_login_failures(ip: str, email: str) -> None:
    key = f"{ip or 'unknown'}|{(email or '').strip().lower()}"
    with _SEC_LOCK:
        _LOGIN_FAILURES.pop(key, None)


def create_doc_access_token(filename: str, viewer_user_id: str, ttl_seconds: int = 1800) -> str:
    now = int(time.time())
    payload = {
        "typ": "verif_doc",
        "fn": filename,
        "sub": viewer_user_id,
        "exp": now + int(ttl_seconds),
    }
    raw_payload = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    payload_b64 = _b64url_encode(raw_payload)
    sig = hmac.new(
        settings.effective_session_secret.encode("utf-8"),
        f"doc:{payload_b64}".encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def verify_doc_access_token(doc_token: str, expected_filename: str) -> dict[str, Any]:
    try:
        payload_b64, sig_b64 = (doc_token or "").split(".", 1)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="Token akses dokumen tidak valid.") from exc

    expected_sig = hmac.new(
        settings.effective_session_secret.encode("utf-8"),
        f"doc:{payload_b64}".encode("ascii"),
        hashlib.sha256,
    ).digest()
    try:
        actual_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(actual_sig, expected_sig):
            raise HTTPException(status_code=403, detail="Akses dokumen verifikasi ditolak.")
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=403, detail="Token dokumen verifikasi tidak valid.") from exc

    if payload.get("typ") != "verif_doc" or payload.get("fn") != expected_filename:
        raise HTTPException(status_code=403, detail="Token tidak cocok dengan dokumen yang diminta.")
    if int(payload.get("exp", 0)) < int(time.time()):
        raise HTTPException(status_code=401, detail="Tautan dokumen kedaluwarsa. Muat ulang halaman.")
    return payload


def sign_verification_data_urls(vdata: dict[str, Any] | None, viewer_user_id: str) -> dict[str, Any]:
    if not isinstance(vdata, dict) or not vdata:
        return {}
    signed = dict(vdata)
    for field in ("ktpPhotoUrl", "farmPhotoUrl", "supportingDocUrl"):
        raw_url = str(signed.get(field) or "").strip()
        base_url = raw_url.split("?", 1)[0]
        if base_url.startswith(PRIVATE_DOC_PREFIX):
            filename = base_url[len(PRIVATE_DOC_PREFIX):].strip("/")
            if filename and "/" not in filename and "\\" not in filename:
                tok = create_doc_access_token(filename, viewer_user_id)
                signed[field] = f"{base_url}?{urlencode({'doc_token': tok})}"
    return signed


def extract_bearer_token(authorization: str | None, query_token: str | None = None) -> str:
    if authorization:
        scheme, _, creds = authorization.partition(" ")
        if scheme.lower() == "bearer" and creds.strip():
            return creds.strip()
    if query_token and query_token.strip():
        return query_token.strip()
    raise HTTPException(status_code=401, detail="Sesi login diperlukan. Silakan masuk terlebih dahulu.")


def get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    if forwarded:
        return forwarded[:64]
    if request.client and request.client.host:
        return str(request.client.host)[:64]
    return ""


def get_current_user(
    authorization: str | None = Header(default=None),
    conn=Depends(get_db),
) -> dict[str, Any]:
    token = extract_bearer_token(authorization)
    claims = decode_access_token(token)
    user_id = str(claims.get("sub") or "").strip()
    if not user_id:
        raise HTTPException(status_code=401, detail="Identitas pengguna tidak ditemukan pada token.")

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT u.user_id, u.company_id, u.user_name, u.user_email, u.user_role, u.user_active,
                   c.company_name, c.company_type, c.city, c.account_status, c.verification_status
            FROM users u
            LEFT JOIN companies c ON c.company_id = u.company_id
            WHERE u.user_id = %s
            """,
            (user_id,),
        )
        row = cur.fetchone()

    if not row or not row.get("user_active"):
        raise HTTPException(status_code=401, detail="Akun pengguna tidak aktif atau tidak ditemukan.")
    return row


def require_farmer(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if current_user["user_role"] not in ("petani", "petugas") or not current_user.get("company_id"):
        raise HTTPException(status_code=403, detail="Akses khusus akun petani mitra.")
    return current_user


def require_buyer(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if current_user["user_role"] != "pembeli":
        raise HTTPException(status_code=403, detail="Akses khusus akun pembeli bisnis.")
    return current_user


def require_admin(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if current_user["user_role"] != "admin":
        raise HTTPException(status_code=403, detail="Akses khusus Admin pengawas platform.")
    return current_user


def record_admin_audit_log(
    conn,
    admin_user: dict[str, Any],
    action_type: str,
    target_type: str,
    target_id: str,
    summary: str,
    before_value: dict[str, Any] | None = None,
    after_value: dict[str, Any] | None = None,
    ip_address: str = "",
) -> None:
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO admin_audit_logs (
                admin_user_id, admin_email, action_type, target_type, target_id,
                summary, before_value, after_value, ip_address
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s)
            """,
            (
                admin_user["user_id"],
                admin_user["user_email"],
                action_type,
                target_type,
                target_id,
                summary,
                json.dumps(before_value or {}, default=str),
                json.dumps(after_value or {}, default=str),
                ip_address,
            ),
        )
