from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator


UserRole = Literal["petani", "buyer"]
FulfillmentMethod = Literal["delivery", "pickup"]
PaymentMethod = Literal["transfer", "cod", "tempo"]
ProductCategory = Literal["Sayur", "Buah", "Rempah", "Beras & Biji"]
ProductGrade = Literal["Grade A", "Grade B", "Grade C"]
ProductUnit = Literal["kg", "ikat", "karung", "peti"]
ProductAvailability = Literal["ready", "preorder"]


def _clean_safe_photo_ref(value: Optional[str]) -> str:
    raw = (value or "").strip()
    if not raw:
        return ""
    lower = raw.lower()
    if lower.startswith("javascript:") or lower.startswith("vbscript:") or lower.startswith("data:text/"):
        raise ValueError("Format tautan foto tidak diizinkan.")
    if lower.startswith("data:image/"):
        raise ValueError("Unggah foto melalui endpoint unggahan file agar tervalidasi server.")
    if raw.startswith("/api/auth/verification-docs/"):
        return raw.split("?", 1)[0]
    if raw.startswith("/uploads/") or raw.startswith("assets/"):
        return raw
    if lower.startswith("https://") or lower.startswith("http://"):
        return raw
    raise ValueError("Path foto tidak valid.")


class DemoLoginRequest(BaseModel):
    role: Optional[Literal["petani", "buyer", "admin"]] = None
    email: str = Field(min_length=4, max_length=120)
    password: str = Field(min_length=3, max_length=120)
    location: Optional[str] = Field(default=None, max_length=150)


class AdminLoginRequest(BaseModel):
    email: str = Field(min_length=4, max_length=120)
    password: str = Field(min_length=4, max_length=120)


class AdminClaimRequest(BaseModel):
    name: str = Field(default="Admin Pengawas Platform", min_length=2, max_length=100)
    email: str = Field(min_length=4, max_length=120)
    password: str = Field(min_length=6, max_length=120)


class RegisterRequest(BaseModel):
    role: UserRole
    name: str = Field(min_length=2, max_length=100)
    business_name: str = Field(min_length=2, max_length=150)
    email: str = Field(min_length=4, max_length=120)
    password: str = Field(min_length=6, max_length=100)
    location: str = Field(default="Bandung", max_length=300)
    phone: str = Field(default="0812-0000-0000", max_length=30)
    business_type: str = Field(default="Restoran / Horeca", max_length=80)
    # Data verifikasi lengkap untuk pendaftaran mitra kebun / petani
    nik: str = Field(default="", max_length=24)
    farm_category: str = Field(default="Pertanian Organik", max_length=80)
    distance_km: Optional[int] = Field(default=None, ge=0, le=500)
    land_area: str = Field(default="", max_length=80)
    land_ownership: str = Field(default="", max_length=80)
    main_commodities: str = Field(default="", max_length=255)
    weekly_capacity: str = Field(default="", max_length=100)
    receiving_hours: str = Field(default="", max_length=60)
    registration_number: str = Field(default="", max_length=80)
    bank_name: str = Field(default="", max_length=60)
    bank_account_number: str = Field(default="", max_length=40)
    bank_account_holder: str = Field(default="", max_length=120)
    ktp_photo_url: str = Field(default="", max_length=500)
    farm_photo_url: str = Field(default="", max_length=500)
    supporting_doc_url: str = Field(default="", max_length=500)
    agreement_accepted: bool = False

    @field_validator("ktp_photo_url", "farm_photo_url", "supporting_doc_url")
    @classmethod
    def check_verification_photos(cls, v: str) -> str:
        return _clean_safe_photo_ref(v)


class FarmerProfileUpdate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    farm_name: str = Field(min_length=2, max_length=150)
    location: str = Field(min_length=2, max_length=150)
    main_commodities: str = Field(default="", max_length=255)
    phone: str = Field(default="", max_length=30)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=3, max_length=120)
    new_password: str = Field(min_length=6, max_length=120)


class FarmerVerificationResubmitRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    business_name: str = Field(min_length=2, max_length=150)
    location: str = Field(min_length=8, max_length=300)
    phone: str = Field(min_length=8, max_length=30)
    nik: str = Field(min_length=16, max_length=24)
    farm_category: str = Field(default="Pertanian Organik", max_length=80)
    distance_km: int = Field(ge=1, le=500)
    land_area: str = Field(min_length=2, max_length=80)
    land_ownership: str = Field(min_length=3, max_length=80)
    main_commodities: str = Field(min_length=3, max_length=255)
    weekly_capacity: str = Field(min_length=2, max_length=100)
    receiving_hours: str = Field(default="06:00 - 16:00 WIB", max_length=60)
    registration_number: str = Field(default="", max_length=80)
    bank_name: str = Field(min_length=2, max_length=60)
    bank_account_number: str = Field(min_length=6, max_length=40)
    bank_account_holder: str = Field(min_length=2, max_length=120)
    ktp_photo_url: str = Field(min_length=5, max_length=500)
    farm_photo_url: str = Field(min_length=5, max_length=500)
    supporting_doc_url: str = Field(default="", max_length=500)
    agreement_accepted: bool = True

    @field_validator("ktp_photo_url", "farm_photo_url", "supporting_doc_url")
    @classmethod
    def check_resubmit_photos(cls, v: str) -> str:
        return _clean_safe_photo_ref(v)


class BuyerProfileUpdate(BaseModel):
    business_name: str = Field(min_length=2, max_length=150)
    business_type: str = Field(default="Restoran / Horeca", max_length=80)
    city: str = Field(default="Bandung", max_length=100)
    receiving_hours: str = Field(default="06:00 - 10:00 WIB", max_length=60)
    phone: str = Field(default="", max_length=30)


class BuyerAddressCreate(BaseModel):
    address: str = Field(min_length=5, max_length=400)
    make_default: bool = True


class ProductUpsertRequest(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    category: ProductCategory
    sub_category: str = Field(default="Sayur Segar", max_length=80)
    grade: Optional[ProductGrade] = None
    stock: float = Field(ge=0)
    unit: ProductUnit = "kg"
    price: float = Field(gt=0)
    moq: float = Field(gt=0, default=1)
    status: ProductAvailability = "ready"
    harvest_date: str
    shelf_life: str = Field(default="5-7 hari penyimpanan sejuk", max_length=150)
    photo: str = Field(default="")
    auto_deduct_stock: bool = True
    description: str = Field(default="", max_length=2000)

    @field_validator("photo")
    @classmethod
    def check_photo(cls, v: str) -> str:
        return _clean_safe_photo_ref(v)


class StockAdjustRequest(BaseModel):
    delta: float


class CheckoutItemInput(BaseModel):
    listing_id: str
    qty: float = Field(gt=0)
    delivery_date: Optional[str] = None
    time_slot: str = "06:00 - 09:00"
    notes: str = Field(default="", max_length=500)


class FarmerDeliveryPlanInput(BaseModel):
    fulfillment_method: FulfillmentMethod = "delivery"
    delivery_date: Optional[str] = None
    time_slot: str = "06:00 - 09:00"
    notes: str = Field(default="", max_length=500)


class CheckoutRequest(BaseModel):
    items: list[CheckoutItemInput] = Field(min_length=1)
    address: str = Field(min_length=3, max_length=400)
    payment_method: PaymentMethod = "transfer"
    per_farmer_plans: dict[str, FarmerDeliveryPlanInput] = Field(default_factory=dict)


class QuickOrderRequest(BaseModel):
    listing_id: str
    qty: float = Field(gt=0)
    fulfillment_method: FulfillmentMethod = "delivery"
    payment_method: PaymentMethod = "transfer"
    delivery_date: Optional[str] = None
    time_slot: str = "06:00 - 09:00"
    address: str = Field(min_length=3, max_length=400)
    notes: str = Field(default="", max_length=500)


class ReorderRequest(BaseModel):
    fulfillment_method: Optional[FulfillmentMethod] = None
    payment_method: Optional[PaymentMethod] = None
    delivery_date: Optional[str] = None
    time_slot: Optional[str] = None
    address: Optional[str] = Field(default=None, max_length=400)
    notes: Optional[str] = Field(default=None, max_length=500)


class OrderStatusUpdateRequest(BaseModel):
    status: Literal["dikonfirmasi", "dikemas", "dikirim", "selesai", "dibatalkan"]
    rejection_reason: Optional[str] = Field(default=None, max_length=500)
    tracking_note: Optional[str] = Field(default=None, max_length=500)


class PaymentProofRequest(BaseModel):
    proof_url: str = Field(min_length=5, max_length=500)
    note: str = Field(default="", max_length=300)

    @field_validator("proof_url")
    @classmethod
    def check_proof(cls, v: str) -> str:
        cleaned = _clean_safe_photo_ref(v)
        if not cleaned:
            raise ValueError("Bukti transfer wajib diunggah.")
        return cleaned


class CompleteHandoverRequest(BaseModel):
    received_by_name: str = Field(min_length=2, max_length=120)
    delivery_proof_url: str = Field(min_length=5, max_length=500)
    delivery_proof_note: str = Field(default="", max_length=400)

    @field_validator("delivery_proof_url")
    @classmethod
    def check_proof(cls, v: str) -> str:
        cleaned = _clean_safe_photo_ref(v)
        if not cleaned:
            raise ValueError("Foto serah terima wajib diunggah.")
        return cleaned


class ReviewSubmitRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    tags: list[str] = Field(default_factory=list)
    comment: str = Field(default="", max_length=1000)
    verified_items: bool = True
    verified_freshness: bool = True
    received_by_name: Optional[str] = Field(default=None, max_length=120)
    delivery_proof_url: Optional[str] = Field(default=None, max_length=500)
    delivery_proof_note: Optional[str] = Field(default=None, max_length=400)

    @field_validator("delivery_proof_url")
    @classmethod
    def check_proof(cls, v: Optional[str]) -> Optional[str]:
        if v is None or not v.strip():
            return None
        return _clean_safe_photo_ref(v)


class ComplaintSubmitRequest(BaseModel):
    item_name: str = Field(min_length=2, max_length=180)
    affected_qty: float = Field(gt=0)
    unit: Optional[str] = None
    category: str = Field(min_length=2, max_length=100)
    photo: str = Field(default="")
    resolution: Literal["replace", "refund"] = "replace"
    description: str = Field(min_length=3, max_length=1000)

    @field_validator("photo")
    @classmethod
    def check_photo(cls, v: str) -> str:
        return _clean_safe_photo_ref(v)


class ComplaintResolveRequest(BaseModel):
    resolution_status: Literal["replacement_sent", "refund_approved", "resolved"]
    response_note: str = Field(min_length=2, max_length=1000)
    refund_amount: Optional[float] = Field(default=None, ge=0)
    stock_adjustment: Literal["restore", "deduct_replacement", "none"] = "none"


class TransactionCreateRequest(BaseModel):
    type: Literal["income", "expense"]
    category: str = Field(min_length=2, max_length=80)
    amount: float = Field(gt=0)
    date: str
    note: str = Field(default="", max_length=500)
    linked_ref: Optional[str] = Field(default=None, max_length=30)


# ============ ADMIN GOVERNANCE SCHEMAS ============

class AdminFarmerBanRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class AdminFarmerModerationNoteRequest(BaseModel):
    note: str = Field(default="", max_length=500)


class AdminDisputeDecisionRequest(BaseModel):
    decision: Literal["refund_buyer", "force_replace", "dismiss_complaint"]
    note: str = Field(min_length=3, max_length=800)
    refund_amount: Optional[float] = Field(default=None, ge=0)
    stock_adjustment: Literal["restore", "deduct_replacement", "none"] = "none"


class AdminProductModerationRequest(BaseModel):
    action: Literal["takedown", "restore"]
    reason: str = Field(default="", max_length=500)


class AdminPartnerVerifyRequest(BaseModel):
    status: Literal["verified", "rejected", "pending"]
    note: str = Field(default="", max_length=500)


class AdminTempoUpdateRequest(BaseModel):
    tempo_enabled: bool
    tempo_limit: float = Field(ge=0, le=500_000_000)
    note: str = Field(default="", max_length=500)
