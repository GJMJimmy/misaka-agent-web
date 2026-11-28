"""Password auth: one shared secret, a signed cookie, and a dependency for the API."""
from __future__ import annotations

import secrets

from fastapi import HTTPException, Request, Response
from itsdangerous import BadSignature, SignatureExpired, TimestampSigner

from . import settings

COOKIE_NAME = "misaka_web_session"
MAX_AGE_SECONDS = 30 * 24 * 3600  # thirty days; long-lived personal server


def _signer() -> TimestampSigner:
    key_path = settings.secret_key_path()
    key_path.parent.mkdir(parents=True, exist_ok=True)
    if not key_path.exists():
        key_path.write_text(secrets.token_hex(32), encoding="utf-8")
    return TimestampSigner(key_path.read_text(encoding="utf-8").strip().encode())


def auth_enabled() -> bool:
    return settings.password() is not None


def login(response: Response, password: str) -> None:
    expected = settings.password()
    if expected is None:
        raise HTTPException(400, "No password is configured; auth is off.")
    if not secrets.compare_digest(password, expected):
        raise HTTPException(401, "Wrong password.")
    token = _signer().sign("ok").decode()
    response.set_cookie(COOKIE_NAME, token, max_age=MAX_AGE_SECONDS, httponly=True,
                        samesite="lax", path="/")


def logout(response: Response) -> None:
    response.delete_cookie(COOKIE_NAME, path="/")


def is_authenticated(request: Request) -> bool:
    if not auth_enabled():
        return True
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        return False
    try:
        _signer().unsign(token, max_age=MAX_AGE_SECONDS)
        return True
    except (BadSignature, SignatureExpired):
        return False


def require_auth(request: Request) -> None:
    if not is_authenticated(request):
        raise HTTPException(401, "Not signed in.")
