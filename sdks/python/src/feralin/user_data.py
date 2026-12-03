"""Açık izinli e-posta/telefon özeti (reklam ağı sunucu dönüşümü, saas-api migrasyonu 0239). Web ve Node SDK ile aynı kurallar; ortak
vektörler `packages/sdk-web/test/user-data-vectors.json`. Düz değer bu süreçte normalize edilip SHA-256 ile özetlenir; olaya, kuyruğa,
loga ve ağa yalnız özet (`fr_user_data`) girer.

- `em`: kırpılmış küçük harfli e-posta; `em_google`: gmail.com / googlemail.com'da `@` öncesi nokta ve `+` sonrası atılmış biçim.
- `ph`: E.164 (`+` ile); `ph_digits`: `+` atılmış E.164. Ülke kodsuz numara telefon sayılmaz.
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

USER_DATA_PROPERTY = "fr_user_data"

# JavaScript `\s` kümesi. Python'un kümesi farklıdır (U+0085, U+001C-U+001F fazla; U+FEFF eksik), özet ayrışmasın diye açık yazılır.
_SPACE = "\t\n\v\f\r    -     　﻿"
_TRIM_RE = re.compile("^[%s]+|[%s]+\\Z" % (_SPACE, _SPACE))
_EMAIL_RE = re.compile("([^%s@]+)@([^%s@]+)\\.([^%s@.]+)" % (_SPACE, _SPACE, _SPACE))
_PHONE_STRIP_RE = re.compile("[%s().-]" % _SPACE)
_PHONE_RE = re.compile(r"\+[1-9][0-9]{7,14}")
_MAX_EMAIL_LENGTH = 254


@dataclass(frozen=True, slots=True)
class UserData:
    """Reklam ağı eşleşmesi için düz e-posta/telefon. Alanlar `repr` çıktısına girmez: değer loga ve hata dökümüne düşmesin."""

    email: str | None = field(default=None, repr=False)
    phone: str | None = field(default=None, repr=False)


def _utf16_length(value: str) -> int:
    """JavaScript `length`: sınırlar bütün SDK'larda UTF-16 birimiyle sayılır."""
    return len(value) + sum(1 for char in value if ord(char) > 0xFFFF)


def _trim(value: str) -> str:
    return _TRIM_RE.sub("", value)


def normalize_email(raw: Any) -> str | None:
    if not isinstance(raw, str):
        return None
    value = _trim(raw).lower()
    if _utf16_length(value) > _MAX_EMAIL_LENGTH:
        return None
    match = _EMAIL_RE.fullmatch(value)
    if match is None:
        return None
    local, _, tail = match.groups()
    return value if _utf16_length(local) <= 64 and 2 <= _utf16_length(tail) <= 24 else None


def google_email(email: str) -> str | None:
    """Google biçimi; yerel kısım boş kalırsa None, öteki alan adlarında değer aynen döner."""
    local, _, domain = email.rpartition("@")
    if domain not in ("gmail.com", "googlemail.com"):
        return email
    local = local.split("+", 1)[0].replace(".", "")
    return "%s@%s" % (local, domain) if local else None


def normalize_phone(raw: Any) -> str | None:
    if not isinstance(raw, str):
        return None
    stripped = _PHONE_STRIP_RE.sub("", raw)
    return stripped if _PHONE_RE.fullmatch(stripped) else None


def _sha256(value: str) -> str:
    # Eşi olmayan vekil (surrogate) JavaScript'te U+FFFD olarak kodlanır; burada da öyle, kodlama hatası fırlamaz.
    return hashlib.sha256(re.sub("[\ud800-\udfff]", "�", value).encode("utf-8")).hexdigest()


def hash_user_data(data: UserData | Mapping[str, Any] | None) -> dict[str, str] | None:
    """Normalize eder ve özetler; geçerli değer yoksa None. Dönüşte düz değer yoktur, fırlatmaz."""
    if isinstance(data, UserData):
        raw_email, raw_phone = data.email, data.phone
    elif isinstance(data, Mapping):
        raw_email, raw_phone = data.get("email"), data.get("phone")
    else:
        return None
    out: dict[str, str] = {}
    email = normalize_email(raw_email)
    if email is not None:
        out["em"] = _sha256(email)
        google = google_email(email)
        if google is not None and google != email:
            out["em_google"] = _sha256(google)
    phone = normalize_phone(raw_phone)
    if phone is not None:
        out["ph"] = _sha256(phone)
        out["ph_digits"] = _sha256(phone[1:])
    return out or None
