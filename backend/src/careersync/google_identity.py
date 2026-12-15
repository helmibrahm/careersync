import base64
import hashlib
import json
import re
from collections.abc import Mapping
from time import time
from typing import cast
from urllib.parse import urlencode

import requests
from google.auth import jwt
from google.auth.exceptions import GoogleAuthError

from .auth_config import PrivateSettings

AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN = "https://oauth2.googleapis.com/token"
CERTIFICATES = "https://www.googleapis.com/oauth2/v1/certs"
ISSUERS = frozenset({"https://accounts.google.com", "accounts.google.com"})
SUBJECT = re.compile(r"[!-~]{1,255}")


class InvalidIdentity(Exception):
    pass


class ProviderUnavailable(Exception):
    pass


def authorization_url(
    settings: PrivateSettings, state: str, nonce: str, verifier: str
) -> str:
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
        .decode()
        .rstrip("=")
    )
    return (
        AUTHORIZE
        + "?"
        + urlencode(
            {
                "client_id": settings.client_id,
                "redirect_uri": settings.redirect_uri,
                "response_type": "code",
                "scope": "openid email",
                "include_granted_scopes": "false",
                "state": state,
                "nonce": nonce,
                "code_challenge": challenge,
                "code_challenge_method": "S256",
                "access_type": "online",
                "prompt": "select_account",
            }
        )
    )


def _document(url: str, data: dict[str, str] | None = None) -> dict[str, object]:
    try:
        with requests.Session() as session:
            session.trust_env = False
            with session.request(
                "POST" if data is not None else "GET",
                url,
                data=data,
                timeout=(3, 5),
                allow_redirects=False,
                stream=True,
            ) as response:
                if response.status_code == 400 and data is not None:
                    raise InvalidIdentity
                if response.status_code != 200:
                    raise ProviderUnavailable
                body = bytearray()
                for chunk in response.iter_content(chunk_size=8192):
                    body.extend(chunk)
                    if len(body) > 65536:
                        raise ProviderUnavailable
                value = json.loads(body)
                if not isinstance(value, dict):
                    raise ProviderUnavailable
                return value
    except requests.RequestException, ValueError:
        raise ProviderUnavailable from None


def verify_signed_token(
    token: str, certificates: Mapping[str, object], audience: str
) -> Mapping[str, object]:
    try:
        header = jwt.decode_header(token)  # type: ignore[no-untyped-call]
        kid = header.get("kid")
        if (
            header.get("alg") != "RS256"
            or not isinstance(kid, str)
            or not isinstance(certificates.get(kid), str)
        ):
            raise InvalidIdentity
        return cast(
            Mapping[str, object],
            jwt.decode(token, certs=certificates, audience=audience),  # type: ignore[no-untyped-call]
        )
    except GoogleAuthError, ValueError, TypeError, AttributeError, KeyError:
        raise InvalidIdentity from None


def validate_claims(claims: Mapping[str, object], client_id: str) -> tuple[str, str]:
    issuer, subject, nonce = claims.get("iss"), claims.get("sub"), claims.get("nonce")
    now = int(time())
    issued, expiry = claims.get("iat"), claims.get("exp")
    if (
        not isinstance(issuer, str)
        or issuer not in ISSUERS
        or claims.get("aud") != client_id
        or ("azp" in claims and claims["azp"] != client_id)
        or not isinstance(issued, int)
        or isinstance(issued, bool)
        or not now - 600 <= issued <= now
        or not isinstance(expiry, int)
        or isinstance(expiry, bool)
        or expiry <= now
        or expiry <= issued
        or not isinstance(subject, str)
        or not SUBJECT.fullmatch(subject)
        or not isinstance(nonce, str)
        or not re.fullmatch(r"[A-Za-z0-9_-]{43}", nonce)
    ):
        raise InvalidIdentity
    return subject, nonce


def exchange(
    settings: PrivateSettings, code: str, verifier: str
) -> Mapping[str, object]:
    response = _document(
        TOKEN,
        {
            "grant_type": "authorization_code",
            "code": code,
            "client_id": settings.client_id,
            "client_secret": settings.client_secret,
            "redirect_uri": settings.redirect_uri,
            "code_verifier": verifier,
        },
    )
    token = response.get("id_token")
    if not isinstance(token, str) or not 1 <= len(token) <= 16384:
        raise InvalidIdentity
    return verify_signed_token(token, _document(CERTIFICATES), settings.client_id)
