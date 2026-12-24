from datetime import date
from typing import Any

STORAGE_GUIDES: dict[str, dict[str, Any]] = {
    "sayur_daun": {
        "groupKey": "sayur_daun",
        "groupLabel": "Sayur Daun Segar",
        "baseShelfDays": 4,
        "storageStandard": "Chiller 2–4°C · Lembap Terkontrol",
        "idealTemp": "2–4°C",
        "idealHumidity": "90–95%",
        "packagingGuide": (
            "Kemas dalam kardus atau plastik berlubang, lalu dinginkan segera setelah petik pagi agar daun tetap renyah."
        ),
    },
    "sayur_buah": {
        "groupKey": "sayur_buah",
        "groupLabel": "Sayur Buah & Buah Segar",
        "baseShelfDays": 7,
        "storageStandard": "Ruang Sejuk 12–15°C · Peti Berventilasi",
        "idealTemp": "12–15°C",
        "idealHumidity": "85–90%",
        "packagingGuide": (
            "Susun maksimal 2–3 lapis di peti berventilasi agar buah bagian bawah tidak memar saat pengangkutan."
        ),
    },
    "umbi": {
        "groupKey": "umbi",
        "groupLabel": "Umbi-Umbian",
        "baseShelfDays": 25,
        "storageStandard": "Gudang Kering Teduh 15–18°C",
        "idealTemp": "15–18°C",
        "idealHumidity": "75–85%",
        "packagingGuide": (
            "Simpan di rak kering berventilasi jauh dari cahaya matahari langsung supaya tidak bertunas atau berubah warna."
        ),
    },
    "rempah": {
        "groupKey": "rempah",
        "groupLabel": "Rempah Rimpang",
        "baseShelfDays": 28,
        "storageStandard": "Ruang Kering Sirkulasi Baik",
        "idealTemp": "16–20°C",
        "idealHumidity": "65–75%",
        "packagingGuide": (
            "Angin-anginkan rimpang hingga permukaan kering sebelum dikemas dalam karung jaring agar bebas jamur."
        ),
    },
    "beras_biji": {
        "groupKey": "beras_biji",
        "groupLabel": "Beras & Biji-Bijian",
        "baseShelfDays": 150,
        "storageStandard": "Gudang Kering di Atas Palet Kayu",
        "idealTemp": "20–25°C",
        "idealHumidity": "< 65%",
        "packagingGuide": (
            "Tempatkan karung di atas palet kayu agar tidak menyentuh lantai lembap dan jaga kemasan tetap rapat."
        ),
    },
    "lainnya": {
        "groupKey": "lainnya",
        "groupLabel": "Komoditas Hortikultura",
        "baseShelfDays": 6,
        "storageStandard": "Ruang Sejuk 8–12°C",
        "idealTemp": "8–12°C",
        "idealHumidity": "80–85%",
        "packagingGuide": (
            "Sortir kualitas sebelum dikemas dan hindari paparan panas matahari langsung saat menunggu jemputan kurir."
        ),
    },
}


def get_commodity_storage_guide(product: dict[str, Any]) -> dict[str, Any]:
    sub_cat = product.get("subCategory") or ""
    name = product.get("name") or ""
    category = product.get("category") or ""
    hay = f"{sub_cat} {name} {category}".lower()

    if any(k in hay for k in ("daun", "bayam", "selada", "kangkung", "sawi")):
        return STORAGE_GUIDES["sayur_daun"]
    if any(k in hay for k in ("umbi", "kentang", "wortel", "ubi")):
        return STORAGE_GUIDES["umbi"]
    if category == "Rempah" or "jahe" in hay or "kunyit" in hay:
        return STORAGE_GUIDES["rempah"]
    if category == "Beras & Biji" or "beras" in hay:
        return STORAGE_GUIDES["beras_biji"]
    if category == "Buah" or any(k in hay for k in ("tomat", "sayur buah", "cabai")):
        return STORAGE_GUIDES["sayur_buah"]
    return STORAGE_GUIDES["lainnya"]


def _diff_days_from_today(iso_date: str) -> int:
    try:
        target = date.fromisoformat(iso_date)
    except ValueError:
        return 0
    return (date.today() - target).days


def evaluate_product_freshness(
    product: dict[str, Any], today_weather: dict[str, Any] | None = None
) -> dict[str, Any]:
    guide = get_commodity_storage_guide(product)
    days_since_harvest = _diff_days_from_today(product.get("harvestDate", ""))
    rain_chance = int((today_weather or {}).get("rainChance", 0))
    humidity = int((today_weather or {}).get("humidity", 0))

    if product.get("status") == "preorder" or days_since_harvest < 0:
        days_until = max(0, abs(days_since_harvest))
        return {
            "productId": product["id"],
            "groupLabel": guide["groupLabel"],
            "baseShelfDays": guide["baseShelfDays"],
            "effectiveShelfDays": guide["baseShelfDays"],
            "ageDays": 0,
            "remainingDays": guide["baseShelfDays"],
            "weatherPenaltyDays": 0,
            "weatherFactorNote": (
                "Prakiraan hujan tinggi — siapkan terpal & jadwalkan panen pagi hari."
                if rain_chance >= 70
                else "Jadwal panen terpantau aman."
            ),
            "status": "preorder",
            "statusLabel": "Panen Hari Ini" if days_until == 0 else f"Panen {days_until} hari lagi",
            "tagClass": "tag-outline",
            "storageStandard": guide["storageStandard"],
            "packagingGuide": guide["packagingGuide"],
            "adviceText": (
                f"Standar simpan bawaan {guide['baseShelfDays']} hari ({guide['storageStandard']}). "
                "Pastikan peti dan kemasan sudah siap sebelum hari panen."
            ),
        }

    is_humid_or_rainy = rain_chance >= 70 or humidity >= 85
    weather_penalty_days = 1 if (is_humid_or_rainy and guide["baseShelfDays"] <= 10) else 0
    effective_shelf_days = max(1, guide["baseShelfDays"] - weather_penalty_days)
    age_days = max(0, days_since_harvest)
    remaining_days = max(0, effective_shelf_days - age_days)

    weather_factor_note = (
        f"Kelembapan {humidity or 85}% & hujan {rain_chance or 70}% mengurangi batas aman -1 hari"
        if weather_penalty_days > 0
        else "Cuaca penyimpanan terpantau normal"
    )

    if remaining_days <= 1:
        return {
            "productId": product["id"],
            "groupLabel": guide["groupLabel"],
            "baseShelfDays": guide["baseShelfDays"],
            "effectiveShelfDays": effective_shelf_days,
            "ageDays": age_days,
            "remainingDays": remaining_days,
            "weatherPenaltyDays": weather_penalty_days,
            "weatherFactorNote": weather_factor_note,
            "status": "kritis",
            "statusLabel": "Kritis Hari Ini" if remaining_days == 0 else "Kritis (Sisa ±1 hari)",
            "tagClass": "tag-error",
            "storageStandard": guide["storageStandard"],
            "packagingGuide": guide["packagingGuide"],
            "adviceText": (
                f"Umur panen sudah {age_days} hari dengan sisa kesegaran ±{remaining_days} hari. "
                "Prioritaskan pengiriman pesanan masuk hari ini atau perbarui stok via Edit."
            ),
        }

    if remaining_days <= 3:
        return {
            "productId": product["id"],
            "groupLabel": guide["groupLabel"],
            "baseShelfDays": guide["baseShelfDays"],
            "effectiveShelfDays": effective_shelf_days,
            "ageDays": age_days,
            "remainingDays": remaining_days,
            "weatherPenaltyDays": weather_penalty_days,
            "weatherFactorNote": weather_factor_note,
            "status": "perhatian",
            "statusLabel": f"Segera Jual (±{remaining_days} hari)",
            "tagClass": "tag-warning",
            "storageStandard": guide["storageStandard"],
            "packagingGuide": guide["packagingGuide"],
            "adviceText": (
                f"Tersisa ±{remaining_days} hari masa segar optimal. "
                f"Jaga pada {guide['storageStandard']} dan dahulukan batch ini pada jadwal pengiriman terdekat."
            ),
        }

    return {
        "productId": product["id"],
        "groupLabel": guide["groupLabel"],
        "baseShelfDays": guide["baseShelfDays"],
        "effectiveShelfDays": effective_shelf_days,
        "ageDays": age_days,
        "remainingDays": remaining_days,
        "weatherPenaltyDays": weather_penalty_days,
        "weatherFactorNote": weather_factor_note,
        "status": "segar",
        "statusLabel": f"Segar Optimal (±{remaining_days} hari)",
        "tagClass": "tag-primary",
        "storageStandard": guide["storageStandard"],
        "packagingGuide": guide["packagingGuide"],
        "adviceText": (
            f"Kondisi masih segar (umur panen {age_days} hari dari batas {effective_shelf_days} hari). "
            f"Terapkan {guide['packagingGuide'][0].lower()}{guide['packagingGuide'][1:]}"
        ),
    }


def get_grade_tag_class(grade: str) -> str:
    if grade == "Grade A":
        return "tag-primary"
    if grade == "Grade B":
        return "tag-warning"
    return "tag-error"


def evaluate_product_grade(
    product: dict[str, Any],
    today_weather: dict[str, Any] | None = None,
    field_blocks: list[dict[str, Any]] | None = None,
    moderation: dict[str, Any] | None = None,
) -> dict[str, Any]:
    freshness = evaluate_product_freshness(product, today_weather)
    blocks = field_blocks or []
    factors: list[dict[str, Any]] = []

    # 1. Usia dari hasil panen terakhir (bobot 45)
    eff_days = freshness["effectiveShelfDays"]
    rem_days = freshness["remainingDays"]
    age_days = freshness["ageDays"]
    f_status = freshness["status"]
    freshness_ratio = (rem_days / eff_days) if eff_days > 0 else 0.0

    age_points = 8
    age_detail = f"Sudah {age_days} hari dari panen (sisa ±{rem_days} hari)"
    if f_status == "preorder":
        age_label = "Panen segar terjadwal (Pre-Order)"
        age_points = 45
        age_detail = f"Siap dipetik langsung saat panen (daya simpan standar {eff_days} hari)"
    else:
        age_label = "Dipetik hari ini (0 hari)" if age_days == 0 else f"{age_days} hari sejak panen terakhir"
        if age_days == 0 or freshness_ratio >= 0.7:
            age_points = 45
            age_detail = (
                f"Baru dipetik hari ini (sisa kesegaran ±{rem_days} hari)"
                if age_days == 0
                else f"Usia {age_days} hari, masih sangat segar (±{rem_days} dari {eff_days} hari)"
            )
        elif freshness_ratio >= 0.45:
            age_points = 34
            age_detail = f"Usia {age_days} hari dari panen terakhir, kesegaran cukup baik (±{rem_days} hari)"
        elif freshness_ratio >= 0.25:
            age_points = 20
            age_detail = f"Usia {age_days} hari — mendekati batas kesegaran (sisa ±{rem_days} hari)"

    factors.append(
        {
            "label": "Usia dari Panen Terakhir",
            "points": age_points,
            "maxPoints": 45,
            "detail": age_detail,
        }
    )

    # 2. Pengaruh cuaca lokasi kebun (bobot 25)
    rain_chance = int((today_weather or {}).get("rainChance", 25))
    humidity = int((today_weather or {}).get("humidity", 72))
    weather_icon = (today_weather or {}).get("icon", "")
    is_thunder_or_heavy = weather_icon == "thunderstorm" or rain_chance >= 85
    is_humid_or_mod = rain_chance >= 70 or humidity >= 85

    weather_points = 25
    weather_detail = f"Cuaca kebun kondusif (hujan {rain_chance}%, kelembapan {humidity}%)"
    if is_thunder_or_heavy:
        weather_points = 10
        weather_detail = f"Hujan lebat/petir ({rain_chance}%) & lembap {humidity}% berisiko menekan mutu petik"
    elif is_humid_or_mod:
        weather_points = 16
        weather_detail = f"Kelembapan {humidity}% / hujan {rain_chance}% mempercepat penurunan kesegaran"

    factors.append(
        {
            "label": "Pengaruh Cuaca Kebun",
            "points": weather_points,
            "maxPoints": 25,
            "detail": weather_detail,
        }
    )

    # 3. Kondisi blok lahan & ketahanan penyimpanan (bobot 15)
    name_tokens = [
        tok for tok in f"{product.get('name', '')} {product.get('subCategory', '')}".lower().split() if len(tok) >= 4
    ]
    matching_block = next(
        (b for b in blocks if any(tok in (b.get("crops") or "").lower() for tok in name_tokens)),
        None,
    )
    has_high_risk = any(b.get("risk") == "high" for b in blocks)

    block_points = 15
    block_detail = "Blok lahan & kondisi pascapanen terpantau aman"
    if matching_block and matching_block.get("risk") == "high":
        block_points = 5
        block_detail = f"Lahan {matching_block.get('name', '')} berisiko tinggi ({matching_block.get('riskLabel', '')})"
    elif (matching_block and matching_block.get("risk") == "medium") or has_high_risk:
        block_points = 10
        block_detail = (
            f"Lahan {matching_block.get('name', '')} perlu pantauan rutin"
            if matching_block
            else "Sebagian blok kebun memiliki risiko cuaca sedang/tinggi"
        )

    factors.append(
        {
            "label": "Kondisi Blok Lahan",
            "points": block_points,
            "maxPoints": 15,
            "detail": block_detail,
        }
    )

    # 4. Reputasi kebun & riwayat komplain (bobot 15)
    bad_complaints = int((moderation or {}).get("badComplaintCount", 0) or 0)
    rating = float(product.get("farmerRating", 4.8) or 4.8)
    rep_points = 15
    rep_detail = f"Reputasi kebun bersih (rating {rating:.1f} · 0 komplain aktif)"
    if bad_complaints >= 2:
        rep_points = 2
        rep_detail = f"Dalam peringatan mutu ({bad_complaints}/3 komplain buruk)"
    elif bad_complaints == 1 or rating < 4.5:
        rep_points = 9
        rep_detail = f"Terdapat {bad_complaints} komplain tercatat (rating {rating:.1f})"

    factors.append(
        {
            "label": "Reputasi & Riwayat Komplain",
            "points": rep_points,
            "maxPoints": 15,
            "detail": rep_detail,
        }
    )

    total_score = min(100, age_points + weather_points + block_points + rep_points)

    if f_status == "kritis":
        grade = "Grade C"
        summary = "Otomatis diturunkan ke Grade C karena sisa umur kesegaran ≤ 1 hari dari panen terakhir."
    elif total_score >= 80 and bad_complaints < 2 and (f_status == "preorder" or freshness_ratio >= 0.6):
        grade = "Grade A"
        summary = "Mutu Prima — hasil panen segar dengan dukungan cuaca, lahan, dan rekam jejak kebun optimal."
    elif total_score >= 55:
        grade = "Grade B"
        summary = "Mutu Baik — layak distribusi B2B dengan penyesuaian usia panen atau faktor cuaca/lahan."
    else:
        grade = "Grade C"
        summary = "Mutu Ekonomis — diprioritaskan untuk penjualan cepat atau kebutuhan olahan dapur."

    return {
        "grade": grade,
        "score": total_score,
        "tagClass": get_grade_tag_class(grade),
        "summary": summary,
        "ageLabel": age_label,
        "lockedNote": "Grade dihitung otomatis oleh sistem dan tidak dapat diubah manual oleh petani.",
        "factors": factors,
    }


def build_farm_weather_advisories(
    products: list[dict[str, Any]],
    weather_forecast: list[dict[str, Any]],
    field_blocks: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    advisories: list[dict[str, Any]] = []
    today = weather_forecast[0] if weather_forecast else None
    tomorrow = weather_forecast[1] if len(weather_forecast) > 1 else None

    leafy_and_fruit = [
        p["name"]
        for p in products
        if get_commodity_storage_guide(p)["baseShelfDays"] <= 10
    ]

    if today and today.get("rainChance", 0) >= 70:
        advisories.append(
            {
                "id": "adv-rain-harvest",
                "priority": "high",
                "priorityLabel": "Prioritas Tinggi",
                "tagClass": "tag-error",
                "title": f"Antisipasi Hujan {today['rainChance']}% — Majukan Panen Pagi",
                "summary": (
                    f"Prakiraan {today['condition']} ({today['tempC']}°C) berisiko membuat sayur daun memar "
                    "dan mempercepat pembusukan setelah petik."
                ),
                "actionItems": [
                    "Selesaikan pemetikan sayur daun dan buah sebelum pukul 13.00 WIB.",
                    "Siapkan terpal penutup di area loading dan gunakan peti berventilasi kering.",
                    "Tunda penyemprotan pupuk daun agar nutrisi tidak terbilas hujan.",
                ],
                "relatedCommodities": leafy_and_fruit[:3],
            }
        )

    if today and today.get("humidity", 0) >= 85:
        advisories.append(
            {
                "id": "adv-humidity-vent",
                "priority": "medium",
                "priorityLabel": "Pantau Kelembapan",
                "tagClass": "tag-warning",
                "title": f"Kelembapan Tinggi ({today['humidity']}%) — Cegah Jamur & Layu",
                "summary": (
                    "Kelembapan di atas 85% meningkatkan risiko embun tepung pada tanaman serta "
                    "memperpendek umur simpan hasil panen hingga 1 hari."
                ),
                "actionItems": [
                    "Buka ventilasi atap greenhouse pada pagi hingga siang hari.",
                    "Pisahkan hasil panen yang basah terkena embun dan angin-anginkan sebelum dikemas.",
                ],
                "relatedCommodities": [p["name"] for p in products if p.get("status") == "ready"][:3],
            }
        )

    high_risk = next((b for b in field_blocks if b.get("risk") == "high"), None)
    if high_risk:
        advisories.append(
            {
                "id": "adv-block-risk",
                "priority": "high",
                "priorityLabel": high_risk.get("riskLabel", "Risiko Tinggi"),
                "tagClass": "tag-error",
                "title": f"Perhatian Lahan: {high_risk['name']}",
                "summary": high_risk.get("advisory", ""),
                "actionItems": [
                    f"Pantau kelembapan tanah ({high_risk.get('soilHumidity', '-')}) dan bersihkan parit drainase.",
                    "Dahulukan panen di bedengan rendah sebelum hujan turun.",
                ],
                "relatedCommodities": [high_risk.get("crops", "")],
            }
        )

    if weather_forecast:
        best_day = min(weather_forecast, key=lambda d: d.get("rainChance", 100))
        advisories.append(
            {
                "id": "adv-best-window",
                "priority": "normal",
                "priorityLabel": "Jendela Optimal",
                "tagClass": "tag-primary",
                "title": f"Hari Terbaik Panen & Perawatan: {best_day['day']} ({best_day['condition']})",
                "summary": (
                    f"Peluang hujan rendah ({best_day['rainChance']}%, suhu {best_day['tempC']}°C). "
                    "Cocok untuk panen umbi, rempah, dan aplikasi nutrisi daun."
                ),
                "actionItems": [
                    "Jadwalkan panen kentang/rempah dalam jumlah besar agar umbi lebih kering dan tahan lama.",
                    (
                        "Hindari pemupukan daun besok karena peluang hujan masih tinggi."
                        if tomorrow and tomorrow.get("rainChance", 0) >= 65
                        else "Lakukan pemupukan rutin atau pembersihan gulma di pagi hari."
                    ),
                ],
                "relatedCommodities": [
                    p["name"]
                    for p in products
                    if get_commodity_storage_guide(p)["baseShelfDays"] > 10
                ][:3],
            }
        )

    return advisories


def get_distinct_storage_guides_for_products(
    products: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    seen: dict[str, dict[str, Any]] = {}
    for p in products:
        guide = get_commodity_storage_guide(p)
        if guide["groupKey"] not in seen:
            seen[guide["groupKey"]] = guide
    return list(seen.values())


def build_dynamic_field_blocks(
    company: dict[str, Any] | None,
    products: list[dict[str, Any]],
    today_weather: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Bangun kartu pemantauan blok lahan secara dinamis dari profil kebun + cuaca live
    (tanpa tabel locations / environmental_events di database)."""
    rain = int((today_weather or {}).get("rainChance", 30))
    humidity = int((today_weather or {}).get("humidity", 74))
    temp = int((today_weather or {}).get("tempC", 23))

    if rain >= 75 or humidity >= 88:
        risk_level = "high"
        risk_label = "Risiko Tinggi Genangan"
        advisory = (
            f"Peluang hujan {rain}% dan kelembapan {humidity}% berpotensi merusak komoditas daun/buah. "
            "Prioritaskan panen pagi dan pastikan parit drainase bersih."
        )
    elif rain >= 50 or humidity >= 80:
        risk_level = "medium"
        risk_label = "Risiko Sedang"
        advisory = (
            f"Kelembapan {humidity}% (hujan {rain}%) perlu pemantauan ventilasi dan pengeringan hasil petik sebelum kemas."
        )
    else:
        risk_level = "low"
        risk_label = "Kondisi Aman"
        advisory = (
            f"Cuaca relatif kondusif ({temp}°C, hujan {rain}%). Jadwal panen dan pemupukan dapat berjalan normal."
        )

    farm_name = (company or {}).get("company_name") or "Lahan Utama Kebun"
    location_str = (company or {}).get("company_address") or (company or {}).get("city") or "Bandung"
    crop_names = [p["name"] for p in products[:4]]
    crops_summary = ", ".join(crop_names) if crop_names else ((company or {}).get("main_commodities") or "Komoditas Hortikultura Aktif")

    return [
        {
            "id": "blk-main",
            "name": f"Lahan Utama — {farm_name} ({location_str})",
            "crops": crops_summary,
            "soilHumidity": f"{min(95, max(55, humidity - 4))}%",
            "phOrTemp": f"pH 6.3 · {temp}°C",
            "risk": risk_level,
            "riskLabel": risk_label,
            "advisory": advisory,
        }
    ]

