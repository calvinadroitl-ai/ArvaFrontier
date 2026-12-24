from __future__ import annotations

from collections import deque
from datetime import datetime, timezone
from email.message import EmailMessage
import ipaddress
import itertools
import json
import logging
import smtplib
import socket
import threading
from typing import Any
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from ..config import settings

logger = logging.getLogger("kebun_harmoni.notifications")

# Log pengiriman notifikasi keluar TIDAK disimpan di database (tabel notification_deliveries
# dihapus). Riwayat singkat disimpan di memori server untuk ditampilkan di panel Admin.
_DELIVERY_LOG: deque[dict[str, Any]] = deque(maxlen=60)
_DELIVERY_LOCK = threading.Lock()
_DELIVERY_SEQ = itertools.count(1)


def get_recent_deliveries() -> list[dict[str, Any]]:
    with _DELIVERY_LOCK:
        return list(reversed(_DELIVERY_LOG))


def validate_outbound_webhook_url(raw_url: str) -> str:
    url = (raw_url or "").strip()
    if not url:
        raise ValueError("URL webhook kosong.")
    parsed = urlparse(url)
    if parsed.scheme not in ("https", "http"):
        raise ValueError("URL webhook harus menggunakan protokol http atau https.")
    host = (parsed.hostname or "").strip()
    if not host:
        raise ValueError("Host webhook tidak valid.")
    if host.lower() in ("localhost", "127.0.0.1", "::1", "0.0.0.0"):
        raise ValueError("Host lokal tidak diizinkan untuk webhook eksternal.")

    try:
        addr_infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), proto=socket.IPPROTO_TCP)
    except socket.gaierror as exc:
        raise ValueError(f"Host webhook tidak dapat diresolusi: {host}") from exc

    for info in addr_infos:
        ip_str = info[4][0]
        ip_obj = ipaddress.ip_address(ip_str)
        if (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        ):
            raise ValueError(f"Alamat IP internal ({ip_str}) ditolak demi keamanan.")
    return url


def _write_delivery_log(
    channel: str,
    recipient: str,
    event_type: str,
    subject: str,
    payload_summary: str,
    status: str,
    error_detail: str | None = None,
) -> None:
    entry = {
        "id": next(_DELIVERY_SEQ),
        "channel": channel,
        "recipient": (recipient or "")[:160],
        "eventType": event_type[:60],
        "subject": subject[:180],
        "payloadSummary": (payload_summary or "")[:800],
        "status": status,
        "errorDetail": (error_detail or "")[:500] or None,
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }
    with _DELIVERY_LOCK:
        _DELIVERY_LOG.append(entry)
    logger.info("[notif:%s] %s -> %s (%s)", channel, event_type, entry["recipient"], status)


def dispatch_outbound_notification(
    event_type: str,
    subject: str,
    message: str,
    recipient_phone: str = "",
    recipient_email: str = "",
    extra: dict[str, Any] | None = None,
) -> None:
    payload = {
        "event": event_type,
        "subject": subject,
        "message": message,
        "recipientPhone": recipient_phone,
        "recipientEmail": recipient_email,
        "extra": extra or {},
    }

    wa_url = (settings.whatsapp_webhook_url or "").strip()
    generic_url = (settings.webhook_url or "").strip()
    target_webhook = wa_url or generic_url
    webhook_channel = "whatsapp" if wa_url else "webhook"

    if target_webhook:
        try:
            safe_url = validate_outbound_webhook_url(target_webhook)
            req = Request(
                safe_url,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json", "User-Agent": "KebunHarmoni-Notifier/1.0"},
                method="POST",
            )
            with urlopen(req, timeout=6) as resp:
                if 200 <= resp.status < 300:
                    _write_delivery_log(
                        webhook_channel,
                        recipient_phone or safe_url,
                        event_type,
                        subject,
                        message,
                        "sent",
                    )
                else:
                    _write_delivery_log(
                        webhook_channel,
                        recipient_phone or safe_url,
                        event_type,
                        subject,
                        message,
                        "failed",
                        f"HTTP {resp.status}",
                    )
        except Exception as exc:
            _write_delivery_log(
                webhook_channel,
                recipient_phone or target_webhook,
                event_type,
                subject,
                message,
                "failed",
                str(exc),
            )
    else:
        _write_delivery_log(
            "whatsapp",
            recipient_phone or "Belum disetel (.env WHATSAPP_WEBHOOK_URL)",
            event_type,
            subject,
            message,
            "skipped_unconfigured",
            "WHATSAPP_WEBHOOK_URL / WEBHOOK_URL belum diisi di .env",
        )

    smtp_host = (settings.smtp_host or "").strip()
    smtp_user = (settings.smtp_user or "").strip()
    if smtp_host and recipient_email:
        try:
            msg = EmailMessage()
            msg["Subject"] = subject
            msg["From"] = (settings.smtp_from or smtp_user or "noreply@kebunharmoni.local").strip()
            msg["To"] = recipient_email
            msg.set_content(message)

            with smtplib.SMTP(smtp_host, int(settings.smtp_port or 587), timeout=8) as server:
                server.ehlo()
                try:
                    server.starttls()
                except smtplib.SMTPException:
                    pass
                if smtp_user and settings.smtp_password:
                    server.login(smtp_user, settings.smtp_password)
                server.send_message(msg)

            _write_delivery_log("email", recipient_email, event_type, subject, message, "sent")
        except Exception as exc:
            _write_delivery_log("email", recipient_email, event_type, subject, message, "failed", str(exc))
    elif recipient_email:
        _write_delivery_log(
            "email",
            recipient_email,
            event_type,
            subject,
            message,
            "skipped_unconfigured",
            "SMTP_HOST belum diisi di .env",
        )
