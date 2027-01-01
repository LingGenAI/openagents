# -*- coding: utf-8 -*-
"""
Login-session endpoints for the workspace web app.

POST /v1/auth/session        Exchange an openagents.org login-handoff custom
                             token for a workspace-issued session JWT.
POST /v1/auth/apple-session  Exchange a native Sign in with Apple identity
                             token for the same kind of session JWT.
POST /v1/auth/session/renew  Trade a still-valid session for a fresh one.
POST /v1/auth/register       Self-hosted email+password account creation.
POST /v1/auth/login          Self-hosted email+password sign-in.

Background: openagents.org logs the user in (Google/GitHub/Apple or our own
email+password accounts), mints a one-time Firebase custom token and redirects
to workspace.openagents.org/auth/callback?ct=... . Normally the browser calls
Firebase's signInWithCustomToken there, which needs Google's Identity Toolkit
— unreachable from mainland China, so those users could register but never
get into the workspace. This endpoint performs the same exchange server-side
(Railway can reach Google), verifies the resulting ID token with the Admin SDK
exactly as a browser-obtained token would be, and returns a session JWT the
client presents as `Authorization: Bearer` from then on. The rest of the API
already accepts that bearer via verify_identity_claims().

The custom token is short-lived (≤1h, single Firebase project) and is only
ever obtained by an already-authenticated openagents.org session, so no extra
proof is required here — the same token would be honoured by Firebase itself.

The self-hosted register/login endpoints own the account instead of borrowing
one: the hosted email+password service is closed-source, and a self-hosted
server frequently cannot reach Google at all. They store a scrypt hash on the
User row (app/local_auth.py) and mint the same workspace session JWT, so the
downstream identity chain (User row, membership reconciliation, roles) is the
provider-agnostic one every other login already uses.
"""

import logging
import re
from datetime import datetime, timezone

from typing import Optional

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.firebase_auth import (
    exchange_custom_token,
    verify_apple_claims,
    mint_workspace_session,
    renew_workspace_session,
    workspace_session_enabled,
)
from app.local_auth import hash_password, normalize_email, verify_password
from app.models import User
from app.response import ResponseCode, json_response, success_response

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1/auth", tags=["Auth"])

_EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


class SessionRequest(BaseModel):
    custom_token: str = Field(..., min_length=1, max_length=4096)


def _session_response(token: str, exp: int, email: str, display_name: Optional[str]):
    """The shape every session-issuing endpoint here returns."""
    return success_response({
        "session_token": token,
        "expires_at": datetime.fromtimestamp(exp, tz=timezone.utc).isoformat(),
        "email": email,
        "display_name": display_name,
    })


@router.post("/session")
def create_session(body: SessionRequest):
    """Exchange a login-handoff custom token for a workspace session.

    Responses:
      200 {session_token, expires_at, email, display_name}
      401 the custom token was rejected (expired, wrong project, tampered)
      503 WORKSPACE_SESSION_SECRET is not configured on this deployment
    """
    if not workspace_session_enabled():
        return json_response(
            ResponseCode.INTERNAL_ERROR,
            "Workspace sessions are not enabled on this server",
            status_code=503,
        )

    claims = exchange_custom_token(body.custom_token)
    if not claims:
        return json_response(
            ResponseCode.UNAUTHORIZED,
            "Sign-in token was rejected. Please sign in again.",
        )

    token, exp = mint_workspace_session(claims)
    logger.info("auth: issued workspace session for %s", claims["email"])
    return _session_response(token, exp, claims["email"], claims.get("display_name"))


@router.post("/session/renew")
def renew_session(authorization: Optional[str] = Header(None)):
    """Trade a still-valid workspace session for a fresh one.

    A session lasts WORKSPACE_SESSION_TTL_DAYS and nothing on a device can
    extend it, so without this a client that signed in once is signed out the
    day it lapses — for Sign in with Apple, which has no other long-lived
    credential, back to the system sign-in sheet. A client presents the session
    it holds as its bearer while it is still valid and gets one with a full TTL
    back; the identity and the original sign-in time are carried over, and a
    session started more than WORKSPACE_SESSION_MAX_AGE_DAYS ago is refused.

    Responses:
      200 {session_token, expires_at, email, display_name}
      401 no bearer, not a workspace session, expired, or past its maximum age
      503 WORKSPACE_SESSION_SECRET is not configured on this deployment
    """
    if not workspace_session_enabled():
        return json_response(
            ResponseCode.INTERNAL_ERROR,
            "Workspace sessions are not enabled on this server",
            status_code=503,
        )

    bearer = None
    if authorization and authorization.lower().startswith("bearer "):
        bearer = authorization[7:].strip()
    renewed = renew_workspace_session(bearer) if bearer else None
    if not renewed:
        return json_response(
            ResponseCode.UNAUTHORIZED,
            "Session can no longer be renewed. Please sign in again.",
        )

    token, exp, claims = renewed
    logger.info("auth: renewed workspace session for %s", claims["email"])
    return _session_response(token, exp, claims["email"], claims.get("display_name"))


class AppleSessionRequest(BaseModel):
    identity_token: str = Field(..., min_length=1, max_length=8192)


@router.post("/apple-session")
def create_apple_session(body: AppleSessionRequest):
    """Exchange a native Sign in with Apple identity token for a workspace session.

    The mobile app's Apple sign-in has no other long-lived credential: Apple's
    identity token expires in ~10 minutes and cannot be refreshed silently, so
    holding it as the bearer meant every cold start re-prompted the system
    sign-in sheet. The token is verified exactly as when it is presented as a
    bearer (Apple JWKS, issuer, audience in APPLE_CLIENT_IDS) and traded for
    the same session JWT /session issues — so the account resolves by email,
    as it already does for an Apple bearer.

    Responses:
      200 {session_token, expires_at, email, display_name}
      401 the identity token was rejected (expired, wrong audience, no email)
      503 WORKSPACE_SESSION_SECRET is not configured on this deployment
    """
    if not workspace_session_enabled():
        return json_response(
            ResponseCode.INTERNAL_ERROR,
            "Workspace sessions are not enabled on this server",
            status_code=503,
        )

    claims = verify_apple_claims(body.identity_token)
    if not claims:
        return json_response(
            ResponseCode.UNAUTHORIZED,
            "Sign in with Apple token was rejected. Please sign in again.",
        )

    # Accounts are keyed by lowercase email; normalise before it is minted
    # into the session and echoed back to the client.
    claims = {**claims, "email": claims["email"].strip().lower()}
    token, exp = mint_workspace_session(claims)
    logger.info("auth: issued workspace session for %s (apple)", claims["email"])
    return _session_response(token, exp, claims["email"], claims.get("display_name"))


# ---------------------------------------------------------------------------
# Self-hosted email+password accounts (local login)
# ---------------------------------------------------------------------------

class LocalRegisterRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=8, max_length=128)
    display_name: Optional[str] = Field(None, max_length=80)


class LocalLoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)


@router.post("/register")
def local_register(body: LocalRegisterRequest, db: Session = Depends(get_db)):
    """Create a self-hosted email+password account and sign it in.

    Responses:
      200 {session_token, expires_at, email, display_name}
      400 the email is not a plausible address, or the password is too short
          (the client enforces both first; this is the backstop)
      409 the email is already registered, or belongs to a provider identity
          (a Google/Apple login owns that address — a local password must
          never take it over); invite-only rows without a provider uid may
          claim the address by setting their password
      503 WORKSPACE_SESSION_SECRET is not configured on this deployment
    """
    if not workspace_session_enabled():
        return json_response(
            ResponseCode.INTERNAL_ERROR,
            "Workspace sessions are not enabled on this server",
            status_code=503,
        )

    email = normalize_email(body.email)
    if not _EMAIL_RE.match(email):
        return json_response(
            ResponseCode.BAD_REQUEST, "Please enter a valid email address."
        )
    if len(body.password) < 8:
        return json_response(
            ResponseCode.BAD_REQUEST, "Password must be at least 8 characters."
        )

    existing = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    if existing is not None and existing.password_hash:
        return json_response(
            ResponseCode.CONFLICT, "This email is already registered. Try signing in."
        )
    if existing is not None and (existing.firebase_uid or existing.apple_sub):
        return json_response(
            ResponseCode.CONFLICT,
            "This email signs in with a provider (Google/Apple). "
            "Use that provider to sign in.",
        )

    if existing is not None:
        # An invited-but-never-signed-in row (get_or_create_user_by_email):
        # claiming the address with a password is the intended first sign-in.
        user = existing
    else:
        user = User(email=email)
        db.add(user)
    user.password_hash = hash_password(body.password)
    if body.display_name and body.display_name.strip():
        user.display_name = body.display_name.strip()
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()

    claims = {
        "email": email,
        "display_name": user.display_name,
        "email_verified": False,
    }
    token, exp = mint_workspace_session(claims)
    logger.info("auth: local register issued workspace session for %s", email)
    return _session_response(token, exp, email, user.display_name)


@router.post("/login")
def local_login(body: LocalLoginRequest, db: Session = Depends(get_db)):
    """Sign in with a self-hosted email+password account.

    Responses:
      200 {session_token, expires_at, email, display_name}
      401 wrong email or password (the message never says which, so a probe
          learns nothing about which addresses exist)
      503 WORKSPACE_SESSION_SECRET is not configured on this deployment
    """
    if not workspace_session_enabled():
        return json_response(
            ResponseCode.INTERNAL_ERROR,
            "Workspace sessions are not enabled on this server",
            status_code=503,
        )

    email = normalize_email(body.email)
    user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    if user is None or not verify_password(body.password, user.password_hash):
        return json_response(
            ResponseCode.UNAUTHORIZED, "Incorrect email or password."
        )

    user.last_login_at = datetime.now(timezone.utc)
    db.commit()

    claims = {
        "email": email,
        "display_name": user.display_name,
        "email_verified": False,
    }
    token, exp = mint_workspace_session(claims)
    logger.info("auth: local login issued workspace session for %s", email)
    return _session_response(token, exp, email, user.display_name)
