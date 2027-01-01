# -*- coding: utf-8 -*-
"""Local email+password accounts for self-hosted deployments.

The open-source workspace resolves human identity from an external login
provider (Google via Firebase, or Sign in with Apple). A self-hosted server
usually has neither — the hosted email+password account service lives in the
closed-source cloud repository. This module gives the self-hosted backend its
own account primitive:

  - POST /v1/auth/register creates the User row with a scrypt password hash
    (``users.password_hash``).
  - POST /v1/auth/login verifies the password and mints a workspace session
    JWT, which the rest of the API already accepts as an identity bearer
    through verify_identity_claims()'s workspace-session branch.

Password hashing uses the standard library's hashlib.scrypt so no new
dependency is introduced. Parameters travel with the hash
(``scrypt$N$r$p$salt$hash``, salt and hash base64 without padding), so future
parameter changes keep old hashes verifiable.
"""

import base64
import hashlib
import hmac
import secrets
from typing import Optional

# scrypt cost parameters. N=2**15/r=8/p=1 costs ~32 MiB and ~100 ms per hash —
# deliberate slowness against offline brute force, cheap enough for a login.
# OpenSSL caps scrypt at ~32 MiB by default, which 128*N*r reaches exactly;
# maxmem is raised accordingly on every call (hash and verify alike).
_N = 2 ** 15
_R = 8
_P = 1
_DKLEN = 32
_MAXMEM = 64 << 20

_SCHEME = "scrypt"


def _b64e(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64d(text: str) -> bytes:
    pad = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + pad)


def hash_password(password: str) -> str:
    """Hash a password for storage: ``scrypt$N$r$p$salt$hash``."""
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=_N, r=_R, p=_P, dklen=_DKLEN,
        maxmem=_MAXMEM,
    )
    return "$".join(
        [_SCHEME, str(_N), str(_R), str(_P), _b64e(salt), _b64e(digest)]
    )


def verify_password(password: str, stored: Optional[str]) -> bool:
    """Constant-time verification of a password against a stored hash.

    False for a None/empty/malformed stored hash (never raises): a row
    without a local password simply has no local login, the caller decides
    what that means.
    """
    if not stored or not password:
        return False
    parts = stored.split("$")
    if len(parts) != 6 or parts[0] != _SCHEME:
        return False
    try:
        n, r, p = int(parts[1]), int(parts[2]), int(parts[3])
        if n <= 0 or r <= 0 or p <= 0 or n > 2 ** 20:
            return False
        salt = _b64d(parts[4])
        expected = _b64d(parts[5])
        digest = hashlib.scrypt(
            password.encode("utf-8"), salt=salt, n=n, r=r, p=p, dklen=len(expected),
            maxmem=_MAXMEM,
        )
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(digest, expected)


def normalize_email(email: str) -> str:
    """Lowercased, trimmed email — the accounts' keying (User.email)."""
    return (email or "").strip().lower()
