from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
import json
import re
import time
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

GEOCODE_TTL_SEC = 6 * 60 * 60  # 6 jam (cache memori, tanpa database)
WEATHER_TTL_SEC = 15 * 60      # 15 menit (cache memori sementara)

_geocode_cache: dict[str, dict[str, Any]] = {}
_weather_cache: dict[str, dict[str, Any]] = {}

DAY_NAMES_ID = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"]
MONTH_NAMES_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]


def _format_date_from_iso(iso_date: str | None, offset_days: int) -> tuple[str, str]:
    dt: date | None = None
    if iso_date:
        try:
            dt = date.fromisoformat(str(iso_date)[:10])
        except ValueError:
            dt = None
    if dt is None:
        dt = date.today() + timedelta(days=offset_days)

    day_label = (
        "Hari Ini"
        if offset_days == 0
        else ("Besok" if offset_days == 1 else DAY_NAMES_ID[dt.weekday()])
    )
    date_label = f"{dt.day} {MONTH_NAMES_ID[dt.month - 1]}"
    return day_label, date_label


def _map_wmo_weather(code_raw: Any) -> tuple[str, str]:
    try:
        code = int(code_raw)
    except (TypeError, ValueError):
        code = 1

    if code in (95, 96, 99):
        return "thunderstorm", "Hujan Petir"
    if code in (65, 66, 67, 82):
        return "rainy", "Hujan Lebat"
    if code in (63, 81):
        return "rainy", "Hujan Sedang"
    if code in (61, 80):
        return "rainy", "Hujan Ringan"
    if code in (51, 53, 55, 56, 57):
        return "rainy", "Gerimis"
    if code in (71, 73, 75, 77, 85, 86):
        return "rainy", "Hujan Dingin"
    if code in (45, 48):
        return "partly_cloudy_day", "Berkabut"
    if code == 3:
        return "partly_cloudy_day", "Berawan Tebal"
    if code in (1, 2):
        return "partly_cloudy_day", "Cerah Berawan"
    return "wb_sunny", "Cerah"


def _degrees_to_cardinal_id(deg_raw: Any) -> str:
    try:
        deg = float(deg_raw)
    except (TypeError, ValueError):
        return "Tenggara"
    dirs = [
        "Utara",
        "Timur Laut",
        "Timur",
        "Tenggara",
        "Selatan",
        "Barat Daya",
        "Barat",
        "Barat Laut",
    ]
    idx = round((deg % 360) / 45) % 8
    return dirs[idx]


def build_fallback_weather(location_query: str, error_note: str | None = None) -> dict[str, Any]:
    templates = [
        {"icon": "thunderstorm", "tempC": 22, "rainChance": 85, "humidity": 88, "condition": "Hujan Lebat Sore", "windSpeedKmh": 16, "windDirection": "Barat Daya"},
        {"icon": "rainy", "tempC": 23, "rainChance": 70, "humidity": 84, "condition": "Hujan Sedang", "windSpeedKmh": 14, "windDirection": "Barat"},
        {"icon": "partly_cloudy_day", "tempC": 25, "rainChance": 35, "humidity": 74, "condition": "Berawan Cerah", "windSpeedKmh": 11, "windDirection": "Barat Laut"},
        {"icon": "wb_sunny", "tempC": 27, "rainChance": 15, "humidity": 66, "condition": "Cerah Optimal", "windSpeedKmh": 9, "windDirection": "Utara"},
        {"icon": "partly_cloudy_day", "tempC": 25, "rainChance": 30, "humidity": 72, "condition": "Cerah Berawan", "windSpeedKmh": 10, "windDirection": "Timur Laut"},
    ]
    forecast = []
    for i, tpl in enumerate(templates):
        day_lbl, date_lbl = _format_date_from_iso(None, i)
        forecast.append({"day": day_lbl, "dateLabel": date_lbl, **tpl})

    meta: dict[str, Any] = {
        "locationQuery": location_query,
        "resolvedAddress": location_query,
        "lat": -7.1778,
        "lng": 107.5714,
        "windSpeedKmh": 16,
        "windDirection": "Barat Daya",
        "source": "fallback",
        "updatedAt": datetime.now(timezone.utc).isoformat(),
        "alerts": [],
    }
    if error_note:
        meta["errorNote"] = error_note

    return {"forecast": forecast, "meta": meta}


def _fetch_json_checked(url: str) -> dict[str, Any]:
    req = Request(url, headers={"Accept": "application/json"}, method="GET")
    try:
        with urlopen(req, timeout=8) as resp:
            body = resp.read().decode("utf-8", errors="replace")
            data = json.loads(body) if body else {}
    except HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace") if exc.fp else ""
        try:
            data = json.loads(raw) if raw else {}
        except ValueError:
            data = {}
        err_msg = str((data or {}).get("reason") or f"HTTP {exc.code}")
        raise RuntimeError(err_msg) from exc
    except URLError as exc:
        raise RuntimeError(f"Koneksi layanan cuaca gagal: {exc.reason}") from exc

    if isinstance(data, dict) and data.get("error") is True:
        raise RuntimeError(str(data.get("reason") or "Gagal mengambil data cuaca."))
    return data if isinstance(data, dict) else {}


def _build_location_candidates(location_query: str) -> list[str]:
    clean = re.sub(r"\s+", " ", location_query or "").strip()

    def strip_prefix(text: str) -> str:
        return re.sub(
            r"^(kec\.?|kecamatan|kab\.?|kabupaten|kota|desa|kel\.?|kelurahan)\s+",
            "",
            text.strip(),
            flags=re.IGNORECASE,
        ).strip()

    candidates: list[str] = []

    def push_unique(val: str) -> None:
        v = val.strip()
        if v and not any(c.lower() == v.lower() for c in candidates):
            candidates.append(v)

    parts = [strip_prefix(p) for p in clean.split(",") if strip_prefix(p)]
    if parts:
        push_unique(parts[0])
    if len(parts) > 1:
        push_unique(" ".join(parts[:2]))
        for extra in parts[1:]:
            push_unique(extra)
    push_unique(strip_prefix(clean.replace(",", " ")))
    return candidates


def _geocode_location(location_query: str) -> dict[str, Any]:
    cache_key = location_query.strip().lower()
    now = time.time()
    cached = _geocode_cache.get(cache_key)
    if cached and cached["expiresAt"] > now:
        return cached

    candidates = _build_location_candidates(location_query)
    matched: dict[str, Any] | None = None

    clean_parts = [
        re.sub(
            r"^(kec\.?|kecamatan|kab\.?|kabupaten|kota|desa|kel\.?|kelurahan)\s+",
            "",
            p.strip(),
            flags=re.IGNORECASE,
        ).strip().lower()
        for p in (location_query or "").split(",")
        if p.strip()
    ]

    def pick_best_match(results: list[dict[str, Any]]) -> dict[str, Any] | None:
        if not results:
            return None
        if len(clean_parts) > 1:
            secondary_tokens = clean_parts[1:]
            for item in results:
                haystack = f"{item.get('name', '')} {item.get('admin2', '')} {item.get('admin1', '')}".lower()
                if any(tok in haystack for tok in secondary_tokens):
                    return item
        return sorted(results, key=lambda x: float(x.get("population") or 0), reverse=True)[0]

    for candidate in candidates:
        qs = urlencode(
            {
                "name": candidate,
                "count": 10,
                "language": "id",
                "format": "json",
                "countryCode": "ID",
            }
        )
        data = _fetch_json_checked(f"https://geocoding-api.open-meteo.com/v1/search?{qs}")
        results = data.get("results") if isinstance(data.get("results"), list) else []
        best = pick_best_match(results)
        if best is not None:
            matched = best
            break

    if matched is None:
        for candidate in candidates:
            qs = urlencode(
                {
                    "name": candidate,
                    "count": 10,
                    "language": "id",
                    "format": "json",
                }
            )
            data = _fetch_json_checked(f"https://geocoding-api.open-meteo.com/v1/search?{qs}")
            results = data.get("results") if isinstance(data.get("results"), list) else []
            best = pick_best_match(results)
            if best is not None:
                matched = best
                break

    if matched is None:
        raise RuntimeError(f'Lokasi "{location_query}" tidak ditemukan pada layanan lokasi cuaca.')

    lat = matched.get("latitude")
    lng = matched.get("longitude")
    if lat is None or lng is None:
        raise RuntimeError("Koordinat lokasi tidak valid dari layanan cuaca.")

    addr_parts: list[str] = []
    for key in ("name", "admin2", "admin1", "country"):
        val = str(matched.get(key) or "").strip()
        if val and not any(p.lower() == val.lower() for p in addr_parts):
            addr_parts.append(val)

    entry = {
        "lat": float(lat),
        "lng": float(lng),
        "formattedAddress": ", ".join(addr_parts) or location_query,
        "expiresAt": now + GEOCODE_TTL_SEC,
    }
    _geocode_cache[cache_key] = entry
    return entry


def fetch_live_open_meteo_weather(location_query: str, force_refresh: bool = False) -> dict[str, Any]:
    normalized = (location_query or "").strip() or "Pangalengan, Bandung"
    cache_key = normalized.lower()
    now = time.time()

    if not force_refresh:
        cached = _weather_cache.get(cache_key)
        if cached and cached["expiresAt"] > now:
            return cached["payload"]

    geo = _geocode_location(normalized)
    qs = urlencode(
        {
            "latitude": geo["lat"],
            "longitude": geo["lng"],
            "current": "temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m",
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,relative_humidity_2m_mean,wind_speed_10m_max,wind_direction_10m_dominant",
            "timezone": "auto",
            "forecast_days": 5,
        }
    )
    data = _fetch_json_checked(f"https://api.open-meteo.com/v1/forecast?{qs}")

    current = data.get("current") or {}
    daily = data.get("daily") or {}

    dates = daily.get("time") if isinstance(daily.get("time"), list) else []
    daily_codes = daily.get("weather_code") if isinstance(daily.get("weather_code"), list) else []
    temp_max_list = daily.get("temperature_2m_max") if isinstance(daily.get("temperature_2m_max"), list) else []
    temp_min_list = daily.get("temperature_2m_min") if isinstance(daily.get("temperature_2m_min"), list) else []
    precip_list = (
        daily.get("precipitation_probability_max")
        if isinstance(daily.get("precipitation_probability_max"), list)
        else []
    )
    humidity_list = (
        daily.get("relative_humidity_2m_mean")
        if isinstance(daily.get("relative_humidity_2m_mean"), list)
        else []
    )
    wind_max_list = daily.get("wind_speed_10m_max") if isinstance(daily.get("wind_speed_10m_max"), list) else []
    wind_dir_list = (
        daily.get("wind_direction_10m_dominant")
        if isinstance(daily.get("wind_direction_10m_dominant"), list)
        else []
    )

    cur_wind_kmh = round(float(current.get("wind_speed_10m") or (wind_max_list[0] if wind_max_list else 12) or 12))
    cur_wind_dir = _degrees_to_cardinal_id(
        current.get("wind_direction_10m")
        if current.get("wind_direction_10m") is not None
        else (wind_dir_list[0] if wind_dir_list else None)
    )

    total_days = min(5, max(len(dates), 5))
    forecast: list[dict[str, Any]] = []

    for idx in range(total_days):
        iso_date = dates[idx] if idx < len(dates) else None
        day_lbl, date_lbl = _format_date_from_iso(iso_date, idx)
        wmo_code = (
            current.get("weather_code")
            if idx == 0 and current.get("weather_code") is not None
            else (daily_codes[idx] if idx < len(daily_codes) else 1)
        )
        icon_name, condition_text = _map_wmo_weather(wmo_code)

        max_t = temp_max_list[idx] if idx < len(temp_max_list) else None
        min_t = temp_min_list[idx] if idx < len(temp_min_list) else None
        if max_t is not None and min_t is not None:
            avg_t = round((float(max_t) + float(min_t)) / 2)
        elif max_t is not None:
            avg_t = round(float(max_t))
        else:
            avg_t = 24

        temp_c = (
            round(float(current["temperature_2m"]))
            if idx == 0 and current.get("temperature_2m") is not None
            else avg_t
        )

        raw_rain = precip_list[idx] if idx < len(precip_list) and precip_list[idx] is not None else (75 if icon_name == "rainy" else 20)
        raw_hum = (
            current.get("relative_humidity_2m")
            if idx == 0 and current.get("relative_humidity_2m") is not None
            else (humidity_list[idx] if idx < len(humidity_list) and humidity_list[idx] is not None else 75)
        )
        raw_wind = (
            cur_wind_kmh
            if idx == 0
            else (wind_max_list[idx] if idx < len(wind_max_list) and wind_max_list[idx] is not None else cur_wind_kmh)
        )
        wind_dir = (
            cur_wind_dir
            if idx == 0
            else _degrees_to_cardinal_id(wind_dir_list[idx] if idx < len(wind_dir_list) else None)
        )

        forecast.append(
            {
                "day": day_lbl,
                "dateLabel": date_lbl,
                "icon": icon_name,
                "tempC": temp_c,
                "rainChance": round(float(raw_rain)),
                "humidity": round(float(raw_hum)),
                "condition": condition_text,
                "windSpeedKmh": round(float(raw_wind)),
                "windDirection": wind_dir,
            }
        )

    alerts = []
    today_day = forecast[0] if forecast else None
    if today_day and (today_day["icon"] == "thunderstorm" or today_day["rainChance"] >= 80 or today_day["windSpeedKmh"] >= 35):
        alerts.append(
            {
                "alertId": f"OM-ALERT-{dates[0] if dates else 'TODAY'}",
                "title": (
                    "Peringatan Hujan Petir & Kelembapan Tinggi"
                    if today_day["icon"] == "thunderstorm"
                    else "Peringatan Curah Hujan Tinggi di Lahan Kebun"
                ),
                "eventType": "WEATHER_ADVISORY",
                "areaName": geo["formattedAddress"],
                "severity": "SEVERE" if today_day["icon"] == "thunderstorm" else "MODERATE",
                "description": (
                    f"Prakiraan hari ini menunjukkan {today_day['condition'].lower()} "
                    f"(peluang hujan {today_day['rainChance']}%, kelembapan {today_day['humidity']}%). "
                    "Majukan jadwal petik ke pagi hari dan periksa drainase lahan."
                ),
                "dataSourceName": "Pemantauan Cuaca Kebun",
                "authorityUri": "",
            }
        )

    payload = {
        "forecast": forecast,
        "meta": {
            "locationQuery": normalized,
            "resolvedAddress": geo["formattedAddress"],
            "lat": geo["lat"],
            "lng": geo["lng"],
            "windSpeedKmh": cur_wind_kmh,
            "windDirection": cur_wind_dir,
            "source": "open_meteo",
            "updatedAt": datetime.now(timezone.utc).isoformat(),
            "alerts": alerts,
        },
    }

    _weather_cache[cache_key] = {
        "payload": payload,
        "expiresAt": now + WEATHER_TTL_SEC,
    }
    return payload


def get_live_weather_safe(location_query: str, force_refresh: bool = False) -> dict[str, Any]:
    try:
        return fetch_live_open_meteo_weather(location_query, force_refresh=force_refresh)
    except Exception as exc:
        return build_fallback_weather(
            location_query,
            f"{exc} (Menampilkan prakiraan cadangan)",
        )
