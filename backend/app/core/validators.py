"""Server-side validators for Indian business identifiers (and international-ready helpers)."""

from __future__ import annotations

import re

GSTIN_REGEX = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")
PAN_REGEX = re.compile(r"^[A-Z]{5}[0-9]{4}[A-Z]$")
PINCODE_REGEX = re.compile(r"^[1-9][0-9]{5}$")
IFSC_REGEX = re.compile(r"^[A-Z]{4}0[A-Z0-9]{6}$")

# GST state codes (including UTs and special economic zones).
GST_STATE_CODES: dict[str, str] = {
    "01": "Jammu and Kashmir",
    "02": "Himachal Pradesh",
    "03": "Punjab",
    "04": "Chandigarh",
    "05": "Uttarakhand",
    "06": "Haryana",
    "07": "Delhi",
    "08": "Rajasthan",
    "09": "Uttar Pradesh",
    "10": "Bihar",
    "11": "Sikkim",
    "12": "Arunachal Pradesh",
    "13": "Nagaland",
    "14": "Manipur",
    "15": "Mizoram",
    "16": "Tripura",
    "17": "Meghalaya",
    "18": "Assam",
    "19": "West Bengal",
    "20": "Jharkhand",
    "21": "Odisha",
    "22": "Chhattisgarh",
    "23": "Madhya Pradesh",
    "24": "Gujarat",
    "26": "Dadra and Nagar Haveli and Daman and Diu",
    "27": "Maharashtra",
    "29": "Karnataka",
    "30": "Goa",
    "31": "Lakshadweep",
    "32": "Kerala",
    "33": "Tamil Nadu",
    "34": "Puducherry",
    "35": "Andaman and Nicobar Islands",
    "36": "Telangana",
    "37": "Andhra Pradesh",
    "38": "Ladakh",
    "97": "Other Territory",
}

# Indian states / UTs with ISO-style codes used for address & serviceability records.
INDIAN_STATES: list[dict[str, str]] = [
    {"name": "Andhra Pradesh", "code": "AP"},
    {"name": "Arunachal Pradesh", "code": "AR"},
    {"name": "Assam", "code": "AS"},
    {"name": "Bihar", "code": "BR"},
    {"name": "Chhattisgarh", "code": "CG"},
    {"name": "Goa", "code": "GA"},
    {"name": "Gujarat", "code": "GJ"},
    {"name": "Haryana", "code": "HR"},
    {"name": "Himachal Pradesh", "code": "HP"},
    {"name": "Jharkhand", "code": "JH"},
    {"name": "Karnataka", "code": "KA"},
    {"name": "Kerala", "code": "KL"},
    {"name": "Madhya Pradesh", "code": "MP"},
    {"name": "Maharashtra", "code": "MH"},
    {"name": "Manipur", "code": "MN"},
    {"name": "Meghalaya", "code": "ML"},
    {"name": "Mizoram", "code": "MZ"},
    {"name": "Nagaland", "code": "NL"},
    {"name": "Odisha", "code": "OD"},
    {"name": "Punjab", "code": "PB"},
    {"name": "Rajasthan", "code": "RJ"},
    {"name": "Sikkim", "code": "SK"},
    {"name": "Tamil Nadu", "code": "TN"},
    {"name": "Telangana", "code": "TS"},
    {"name": "Tripura", "code": "TR"},
    {"name": "Uttar Pradesh", "code": "UP"},
    {"name": "Uttarakhand", "code": "UK"},
    {"name": "West Bengal", "code": "WB"},
    {"name": "Andaman and Nicobar Islands", "code": "AN"},
    {"name": "Chandigarh", "code": "CH"},
    {"name": "Dadra and Nagar Haveli and Daman and Diu", "code": "DH"},
    {"name": "Delhi", "code": "DL"},
    {"name": "Jammu and Kashmir", "code": "JK"},
    {"name": "Ladakh", "code": "LA"},
    {"name": "Lakshadweep", "code": "LD"},
    {"name": "Puducherry", "code": "PY"},
]

STATE_NAME_BY_CODE = {s["code"].upper(): s["name"] for s in INDIAN_STATES}
STATE_CODE_BY_NAME = {s["name"].lower(): s["code"] for s in INDIAN_STATES}
# Common aliases used in addresses / natural language.
STATE_ALIASES = {
    "up": "Uttar Pradesh",
    "uttar pradesh": "Uttar Pradesh",
    "mp": "Madhya Pradesh",
    "madhya pradesh": "Madhya Pradesh",
    "maharashtra": "Maharashtra",
    "mh": "Maharashtra",
    "karnataka": "Karnataka",
    "ka": "Karnataka",
    "tamil nadu": "Tamil Nadu",
    "tn": "Tamil Nadu",
    "telangana": "Telangana",
    "ts": "Telangana",
    "delhi": "Delhi",
    "new delhi": "Delhi",
    "gujarat": "Gujarat",
    "gj": "Gujarat",
    "west bengal": "West Bengal",
    "wb": "West Bengal",
    "rajasthan": "Rajasthan",
    "rj": "Rajasthan",
    "punjab": "Punjab",
    "pb": "Punjab",
    "haryana": "Haryana",
    "hr": "Haryana",
    "kerala": "Kerala",
    "kl": "Kerala",
    "bihar": "Bihar",
    "br": "Bihar",
    "odisha": "Odisha",
    "orissa": "Odisha",
    "od": "Odisha",
    "assam": "Assam",
    "jharkhand": "Jharkhand",
    "chhattisgarh": "Chhattisgarh",
    "chattisgarh": "Chhattisgarh",
    "uttarakhand": "Uttarakhand",
    "himachal pradesh": "Himachal Pradesh",
    "goa": "Goa",
    "jammu and kashmir": "Jammu and Kashmir",
    "chandigarh": "Chandigarh",
    "puducherry": "Puducherry",
    "pondicherry": "Puducherry",
}


def normalize_gstin(value: str) -> str:
    return re.sub(r"\s+", "", value or "").upper()


def gstin_checksum_char(first_14: str) -> str:
    chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    total = 0
    for index, ch in enumerate(first_14):
        value = chars.index(ch)
        factor = 1 if index % 2 == 0 else 2
        product = value * factor
        total += product // 36 + product % 36
    return chars[(36 - total % 36) % 36]


def is_valid_gstin(value: str | None, require_active_state: bool = True) -> bool:
    if not value:
        return False
    gstin = normalize_gstin(value)
    if not GSTIN_REGEX.match(gstin):
        return False
    if require_active_state and gstin[:2] not in GST_STATE_CODES:
        return False
    return gstin_checksum_char(gstin[:14]) == gstin[14]


def normalize_pan(value: str) -> str:
    return re.sub(r"\s+", "", value or "").upper()


def is_valid_pan(value: str | None) -> bool:
    if not value:
        return False
    return bool(PAN_REGEX.match(normalize_pan(value)))


def normalize_phone(value: str) -> str:
    """Normalise an Indian mobile number to E.164. Raises ValueError when invalid."""
    raw = re.sub(r"[\s\-().]", "", value or "")
    if raw.startswith("00"):
        raw = "+" + raw[2:]
    if raw.startswith("+"):
        digits = raw[1:]
        if not digits.isdigit() or not (8 <= len(digits) <= 15):
            raise ValueError("Phone number must be in international format, e.g. +91XXXXXXXXXX")
        if digits.startswith("91"):
            local = digits[2:]
            if len(local) != 10 or local[0] not in "6789":
                raise ValueError("Enter a valid 10-digit Indian mobile number")
        return "+" + digits
    digits = raw
    if digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    if len(digits) != 10 or digits[0] not in "6789":
        raise ValueError("Enter a valid 10-digit Indian mobile number")
    return "+91" + digits


def is_valid_pincode(value: str | None, country: str = "IN") -> bool:
    if country.upper() != "IN":
        return bool(value and 3 <= len(value) <= 12)
    return bool(value and PINCODE_REGEX.match(value.strip()))


def normalize_state(value: str | None) -> tuple[str, str] | None:
    """Return (state_name, state_code) for a known Indian state name or code."""
    if not value:
        return None
    key = value.strip().lower()
    name = STATE_ALIASES.get(key)
    if not name and key.upper() in STATE_NAME_BY_CODE:
        name = STATE_NAME_BY_CODE[key.upper()]
    if not name:
        return None
    code = STATE_CODE_BY_NAME[name.lower()]
    return name, code
