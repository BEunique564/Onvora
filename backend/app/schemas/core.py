"""Pydantic request schemas (validation layer). Response payloads are built in routers."""

from __future__ import annotations

import re
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

from app.core.validators import (
    is_valid_gstin,
    is_valid_pan,
    is_valid_pincode,
    normalize_gstin,
    normalize_pan,
    normalize_phone,
    normalize_state,
)

PASSWORD_MIN = 10


def validate_password_strength(value: str) -> str:
    if len(value) < PASSWORD_MIN:
        raise ValueError(f"Password must be at least {PASSWORD_MIN} characters long")
    if not re.search(r"[A-Z]", value):
        raise ValueError("Password must include an uppercase letter")
    if not re.search(r"[a-z]", value):
        raise ValueError("Password must include a lowercase letter")
    if not re.search(r"[0-9]", value):
        raise ValueError("Password must include a number")
    return value


# --------------------------------------------------------------------------- auth
class RegisterIn(BaseModel):
    email: EmailStr
    password: str
    full_name: str = Field(min_length=2, max_length=120)
    phone: str
    account_type: Literal["buyer", "vendor"]

    @field_validator("email")
    @classmethod
    def _lower_email(cls, value: str) -> str:
        return value.strip().lower()

    @field_validator("password")
    @classmethod
    def _password(cls, value: str) -> str:
        return validate_password_strength(value)

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str) -> str:
        return normalize_phone(value)

    @field_validator("full_name")
    @classmethod
    def _name(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if len(cleaned) < 2:
            raise ValueError("Enter your full name")
        return cleaned


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=200)

    @field_validator("email")
    @classmethod
    def _lower_email(cls, value: str) -> str:
        return value.strip().lower()


class OtpRequestIn(BaseModel):
    email: EmailStr
    purpose: Literal["login", "signup"] = "login"
    account_type: Literal["buyer", "vendor"] | None = None
    full_name: str | None = Field(default=None, max_length=120)
    phone: str | None = None

    @field_validator("email")
    @classmethod
    def _lower_email(cls, value: str) -> str:
        return value.strip().lower()

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        return normalize_phone(value) if value else value

    @field_validator("full_name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        if value is None:
            return value
        cleaned = " ".join(value.split())
        return cleaned or None

    @model_validator(mode="after")
    def _signup_fields(self):
        if self.purpose == "signup":
            if self.account_type not in {"buyer", "vendor"}:
                raise ValueError("Choose whether you are buying or selling")
            if not self.full_name or len(self.full_name) < 2:
                raise ValueError("Enter your full name")
            if not self.phone:
                raise ValueError("Enter a valid mobile number")
        return self


class OtpVerifyIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")

    @field_validator("email")
    @classmethod
    def _lower_email(cls, value: str) -> str:
        return value.strip().lower()

    @field_validator("code")
    @classmethod
    def _strip_code(cls, value: str) -> str:
        return value.strip()


class GoogleAuthIn(BaseModel):
    credential: str = Field(min_length=20, max_length=8192)
    account_type: Literal["buyer", "vendor"] = "buyer"


class RefreshIn(BaseModel):
    refresh_token: str | None = None


class UpdateMeIn(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = None

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        return normalize_phone(value) if value else value


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def _password(cls, value: str) -> str:
        return validate_password_strength(value)


# --------------------------------------------------------------------------- shared address
class AddressMixin(BaseModel):
    address_line1: str = Field(min_length=3, max_length=220)
    address_line2: str | None = Field(default=None, max_length=220)
    city: str = Field(min_length=2, max_length=100)
    district: str | None = Field(default=None, max_length=100)
    state: str = Field(min_length=2, max_length=100)
    pincode: str = Field(min_length=3, max_length=12)
    country: str = Field(default="IN", min_length=2, max_length=2)
    state_code: str | None = Field(default=None)

    @field_validator("country")
    @classmethod
    def _country(cls, value: str) -> str:
        return value.strip().upper()

    @model_validator(mode="after")
    def _validate_region(self):
        if self.country == "IN":
            normalized = normalize_state(self.state)
            if not normalized:
                raise ValueError("Select a valid Indian state or union territory")
            self.state, self.state_code = normalized
            if not is_valid_pincode(self.pincode, "IN"):
                raise ValueError("Enter a valid 6-digit Indian PIN code")
        else:
            self.state_code = self.state.strip().upper()[:8]
            if not is_valid_pincode(self.pincode, self.country):
                raise ValueError("Enter a valid postal code")
        self.address_line1 = self.address_line1.strip()
        self.city = self.city.strip().title()
        self.pincode = self.pincode.strip()
        return self


# --------------------------------------------------------------------------- organisation
class OrganisationCreate(AddressMixin):
    name: str = Field(min_length=2, max_length=180)
    legal_name: str | None = Field(default=None, max_length=220)
    org_type: Literal["private_limited", "llp", "partnership", "proprietorship", "institution", "government", "other"]
    industry: str = Field(min_length=2, max_length=120)
    business_size: Literal["micro", "small", "medium", "large", "enterprise"]
    gstin: str | None = None
    pan: str | None = None
    description: str | None = Field(default=None, max_length=2000)
    contact_name: str = Field(min_length=2, max_length=120)
    contact_email: EmailStr
    contact_phone: str
    website: str | None = Field(default=None, max_length=255)
    category_ids: list[UUID] = Field(default_factory=list)
    expected_needs: str | None = Field(default=None, max_length=1000)

    @field_validator("gstin")
    @classmethod
    def _gstin(cls, value: str | None) -> str | None:
        if not value:
            return None
        normalized = normalize_gstin(value)
        if not is_valid_gstin(normalized):
            raise ValueError("Enter a valid 15-character GSTIN (checksum failed)")
        return normalized

    @field_validator("pan")
    @classmethod
    def _pan(cls, value: str | None) -> str | None:
        if not value:
            return None
        normalized = normalize_pan(value)
        if not is_valid_pan(normalized):
            raise ValueError("Enter a valid PAN (e.g. ABCDE1234F)")
        return normalized

    @field_validator("contact_email")
    @classmethod
    def _email(cls, value: str) -> str:
        return value.strip().lower()

    @field_validator("contact_phone")
    @classmethod
    def _phone(cls, value: str) -> str:
        return normalize_phone(value)

    @field_validator("website")
    @classmethod
    def _website(cls, value: str | None) -> str | None:
        if not value:
            return None
        value = value.strip()
        if not value.startswith(("http://", "https://")):
            value = "https://" + value
        return value


class OrganisationUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=180)
    legal_name: str | None = Field(default=None, max_length=220)
    industry: str | None = Field(default=None, min_length=2, max_length=120)
    business_size: Literal["micro", "small", "medium", "large", "enterprise"] | None = None
    description: str | None = Field(default=None, max_length=2000)
    gstin: str | None = None
    website: str | None = Field(default=None, max_length=255)
    contact_name: str | None = Field(default=None, min_length=2, max_length=120)
    contact_email: EmailStr | None = None
    contact_phone: str | None = None
    category_ids: list[UUID] | None = None
    expected_needs: str | None = Field(default=None, max_length=1000)
    address_line1: str | None = Field(default=None, min_length=3, max_length=220)
    address_line2: str | None = Field(default=None, max_length=220)
    city: str | None = Field(default=None, min_length=2, max_length=100)
    district: str | None = Field(default=None, max_length=100)
    state: str | None = None
    pincode: str | None = None

    @field_validator("gstin")
    @classmethod
    def _gstin(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        normalized = normalize_gstin(value)
        if not is_valid_gstin(normalized):
            raise ValueError("Enter a valid 15-character GSTIN (checksum failed)")
        return normalized

    @field_validator("contact_email")
    @classmethod
    def _email(cls, value: str | None) -> str | None:
        return value.strip().lower() if value else value

    @field_validator("contact_phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        return normalize_phone(value) if value else value

    @field_validator("state")
    @classmethod
    def _state(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = normalize_state(value)
        if not normalized:
            raise ValueError("Select a valid Indian state or union territory")
        return normalized[0]

    @field_validator("pincode")
    @classmethod
    def _pincode(cls, value: str | None) -> str | None:
        if value is not None and not is_valid_pincode(value, "IN"):
            raise ValueError("Enter a valid 6-digit Indian PIN code")
        return value

    @field_validator("website")
    @classmethod
    def _website(cls, value: str | None) -> str | None:
        if not value:
            return None
        value = value.strip()
        if not value.startswith(("http://", "https://")):
            value = "https://" + value
        return value


class InvitationCreate(BaseModel):
    email: EmailStr
    role: Literal["org_admin", "org_member"] = "org_member"

    @field_validator("email")
    @classmethod
    def _lower(cls, value: str) -> str:
        return value.strip().lower()


class MemberRoleUpdate(BaseModel):
    role: Literal["org_admin", "org_member"]


# --------------------------------------------------------------------------- vendor
class ServiceLocationIn(BaseModel):
    state: str
    city: str | None = Field(default=None, max_length=100)
    country: str = "IN"
    state_code: str | None = None

    @model_validator(mode="after")
    def _normalize(self):
        self.country = self.country.upper()
        if self.country == "IN":
            normalized = normalize_state(self.state)
            if not normalized:
                raise ValueError(f"Unknown Indian state: {self.state}")
            self.state, self.state_code = normalized
        else:
            self.state_code = self.state.upper()[:8]
        self.city = self.city.strip().title() if self.city else None
        return self


class CatalogueItemIn(BaseModel):
    kind: Literal["product", "service"]
    category_id: UUID
    name: str = Field(min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=3000)
    unit: str | None = Field(default=None, max_length=32)
    indicative_price: Decimal | None = Field(default=None, ge=0)
    currency: str = Field(default="INR", min_length=3, max_length=3)
    specifications: dict = Field(default_factory=dict)
    is_active: bool = True

    @field_validator("currency")
    @classmethod
    def _currency(cls, value: str) -> str:
        return value.upper()


class CatalogueItemUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=3000)
    unit: str | None = Field(default=None, max_length=32)
    indicative_price: Decimal | None = Field(default=None, ge=0)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    specifications: dict | None = None
    is_active: bool | None = None


class VendorCreate(AddressMixin):
    legal_name: str = Field(min_length=2, max_length=220)
    display_name: str = Field(min_length=2, max_length=180)
    business_type: Literal[
        "manufacturer",
        "wholesaler",
        "distributor",
        "dealer",
        "contractor",
        "service_provider",
        "consultant",
        "other",
    ]
    gstin: str | None = None
    pan: str | None = None
    description: str | None = Field(default=None, max_length=3000)
    years_experience: int = Field(ge=0, le=150)
    contact_name: str = Field(min_length=2, max_length=120)
    contact_email: EmailStr
    contact_phone: str
    website: str | None = Field(default=None, max_length=255)
    delivery_capabilities: str | None = Field(default=None, max_length=1500)
    installation_capabilities: str | None = Field(default=None, max_length=1500)
    warranty_support: str | None = Field(default=None, max_length=1500)
    pricing_note: str | None = Field(default=None, max_length=1500)
    category_ids: list[UUID] = Field(default_factory=list)
    primary_category_id: UUID | None = None
    service_locations: list[ServiceLocationIn] = Field(default_factory=list)

    @field_validator("gstin")
    @classmethod
    def _gstin(cls, value: str | None) -> str | None:
        if not value:
            return None
        normalized = normalize_gstin(value)
        if not is_valid_gstin(normalized):
            raise ValueError("Enter a valid 15-character GSTIN (checksum failed)")
        return normalized

    @field_validator("pan")
    @classmethod
    def _pan(cls, value: str | None) -> str | None:
        if not value:
            return None
        normalized = normalize_pan(value)
        if not is_valid_pan(normalized):
            raise ValueError("Enter a valid PAN (e.g. ABCDE1234F)")
        return normalized

    @field_validator("contact_email")
    @classmethod
    def _email(cls, value: str) -> str:
        return value.strip().lower()

    @field_validator("contact_phone")
    @classmethod
    def _phone(cls, value: str) -> str:
        return normalize_phone(value)

    @model_validator(mode="after")
    def _check_categories(self):
        if len(set(self.category_ids)) < 1:
            raise ValueError("Select at least one product or service category")
        if len(set(self.category_ids)) > 12:
            raise ValueError("Select up to 12 categories")
        if not self.service_locations:
            raise ValueError("Add at least one serviceable location")
        if self.primary_category_id and self.primary_category_id not in self.category_ids:
            raise ValueError("Primary category must be one of the selected categories")
        return self


class VendorUpdate(BaseModel):
    legal_name: str | None = Field(default=None, min_length=2, max_length=220)
    display_name: str | None = Field(default=None, min_length=2, max_length=180)
    business_type: (
        Literal[
            "manufacturer",
            "wholesaler",
            "distributor",
            "dealer",
            "contractor",
            "service_provider",
            "consultant",
            "other",
        ]
        | None
    ) = None
    gstin: str | None = None
    description: str | None = Field(default=None, max_length=3000)
    years_experience: int | None = Field(default=None, ge=0, le=150)
    contact_name: str | None = Field(default=None, min_length=2, max_length=120)
    contact_email: EmailStr | None = None
    contact_phone: str | None = None
    website: str | None = Field(default=None, max_length=255)
    delivery_capabilities: str | None = Field(default=None, max_length=1500)
    installation_capabilities: str | None = Field(default=None, max_length=1500)
    warranty_support: str | None = Field(default=None, max_length=1500)
    pricing_note: str | None = Field(default=None, max_length=1500)
    category_ids: list[UUID] | None = None
    primary_category_id: UUID | None = None
    service_locations: list[ServiceLocationIn] | None = None
    address_line1: str | None = Field(default=None, min_length=3, max_length=220)
    address_line2: str | None = Field(default=None, max_length=220)
    city: str | None = Field(default=None, min_length=2, max_length=100)
    district: str | None = Field(default=None, max_length=100)
    state: str | None = None
    pincode: str | None = None

    @field_validator("gstin")
    @classmethod
    def _gstin(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        normalized = normalize_gstin(value)
        if not is_valid_gstin(normalized):
            raise ValueError("Enter a valid 15-character GSTIN (checksum failed)")
        return normalized

    @field_validator("contact_email")
    @classmethod
    def _email(cls, value: str | None) -> str | None:
        return value.strip().lower() if value else value

    @field_validator("contact_phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        return normalize_phone(value) if value else value

    @field_validator("state")
    @classmethod
    def _state(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = normalize_state(value)
        if not normalized:
            raise ValueError("Select a valid Indian state or union territory")
        return normalized[0]

    @field_validator("pincode")
    @classmethod
    def _pincode(cls, value: str | None) -> str | None:
        if value is not None and not is_valid_pincode(value, "IN"):
            raise ValueError("Enter a valid 6-digit Indian PIN code")
        return value

    @field_validator("website")
    @classmethod
    def _website(cls, value: str | None) -> str | None:
        if not value:
            return None
        value = value.strip()
        if not value.startswith(("http://", "https://")):
            value = "https://" + value
        return value
