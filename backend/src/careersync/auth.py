import base64
import hashlib
import hmac
import re
from datetime import datetime, timedelta
from secrets import token_urlsafe
from uuid import UUID

from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy import delete, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, sessionmaker

from . import google_identity as google
from .auth_config import CALLBACK_PATH, PrivateSettings
from .identity_models import (
    AuthAudit,
    AuthQuota,
    BrowserSession,
    OAuthFlow,
    Owner,
    User,
)
from .models import utc_now
from .service import Problem

SESSION_COOKIE = "__Host-careersync-session"
FLOW_COOKIE = "__Host-careersync-login"
TOKEN_FORMAT = re.compile(r"[A-Za-z0-9_-]{43}")
IDLE = timedelta(minutes=30)
ABSOLUTE = timedelta(hours=12)
FLOW_TTL = timedelta(minutes=5)


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def audit(db: Session, action: str) -> None:
    db.add(AuthAudit(action=action))


def no_session() -> Problem:
    return Problem(401, "no_session", "Sign in to the private workspace.")


def set_cookie(response: Response, name: str, value: str, age: timedelta) -> None:
    response.set_cookie(
        name,
        value,
        max_age=int(age.total_seconds()),
        secure=True,
        httponly=True,
        samesite="lax",
        path="/",
    )


def clear_cookie(response: Response, name: str) -> None:
    response.delete_cookie(name, secure=True, httponly=True, samesite="lax", path="/")


def cookie(request: Request, name: str) -> str:
    value = request.cookies.get(name, "")
    return value if TOKEN_FORMAT.fullmatch(value) else ""


def rate_limit(db: Session, name: str, maximum: int, now: datetime) -> bool:
    minute = int(now.timestamp()) // 60
    candidate = insert(AuthQuota).values(name=name, bucket=minute, count=1)
    row = db.scalar(
        candidate.on_conflict_do_update(
            index_elements=[AuthQuota.name],
            set_={"bucket": AuthQuota.bucket, "count": AuthQuota.count + 1},
            where=(AuthQuota.bucket == minute) & (AuthQuota.count < maximum),
        ).returning(AuthQuota.count)
    )
    if row is not None:
        return True
    return (
        db.scalar(
            update(AuthQuota)
            .where(AuthQuota.name == name, AuthQuota.bucket < minute)
            .values(bucket=minute, count=1)
            .returning(AuthQuota.count)
        )
        is not None
    )


class PrivateAuth:
    def __init__(
        self, settings: PrivateSettings, sessions: sessionmaker[Session]
    ) -> None:
        self.settings = settings
        self.sessions = sessions
        self.flow_crypto = Fernet(
            base64.urlsafe_b64encode(
                hmac.digest(settings.key, b"flow-encryption", "sha256")
            )
        )

    def keyed_digest(self, purpose: str, value: str) -> str:
        return hmac.new(
            self.settings.key, f"{purpose}:{value}".encode(), "sha256"
        ).hexdigest()

    def require_origin(self, request: Request) -> None:
        if (
            request.headers.getlist("origin") != [self.settings.origin]
            or request.headers.get("sec-fetch-site") == "cross-site"
        ):
            raise Problem(403, "csrf_failed", "Request origin is not allowed.")

    def require_csrf(self, request: Request, token: str) -> None:
        self.require_origin(request)
        values = request.headers.getlist("x-csrf-token")
        if (
            len(values) != 1
            or not re.fullmatch(r"[0-9a-f]{64}", values[0])
            or not hmac.compare_digest(values[0], self.keyed_digest("csrf", token))
        ):
            raise Problem(403, "csrf_failed", "The session security token is invalid.")

    def current_session(
        self, request: Request, *, touch: bool = False, csrf: bool = False
    ) -> tuple[UUID, str, datetime]:
        token = cookie(request, SESSION_COOKIE)
        if not token:
            raise no_session()
        key = self.keyed_digest("session", token)
        now = utc_now()
        with self.sessions.begin() as db:
            record = db.scalar(
                select(BrowserSession)
                .join(Owner, Owner.id == BrowserSession.owner_id)
                .where(
                    BrowserSession.digest == key,
                    BrowserSession.idle_until > now,
                    BrowserSession.expires_at > now,
                    Owner.kind == "private",
                )
            )
            if record is None:
                raise no_session()
            if csrf:
                self.require_csrf(request, token)
            idle_until = record.idle_until
            if (
                touch
                and record.expires_at > idle_until
                and idle_until <= now + IDLE - timedelta(minutes=1)
            ):
                expiry = min(now + IDLE, record.expires_at)
                if db.scalar(
                    update(BrowserSession)
                    .where(
                        BrowserSession.digest == key,
                        BrowserSession.idle_until > now,
                        BrowserSession.idle_until < expiry,
                    )
                    .values(idle_until=expiry)
                    .returning(BrowserSession.digest)
                ):
                    idle_until = expiry
            return record.owner_id, token, min(idle_until, record.expires_at)

    def login(self, request: Request) -> RedirectResponse:
        self.require_origin(request)
        now = utc_now()
        state, nonce, verifier, binding = (token_urlsafe(32) for _ in range(4))
        with self.sessions.begin() as db:
            if not rate_limit(db, "login", 20, now):
                raise Problem(
                    429,
                    "rate_limited",
                    "Too many sign-in attempts. Try again in a minute.",
                )
            if db.scalar(select(Owner.id).where(Owner.kind == "private")) is None:
                # Commit the quota even when the administrator has not enrolled an owner.
                configured = False
            else:
                configured = True
                db.execute(delete(OAuthFlow).where(OAuthFlow.expires_at <= now))
                db.execute(
                    delete(BrowserSession).where(
                        or_(
                            BrowserSession.idle_until <= now,
                            BrowserSession.expires_at <= now,
                        )
                    )
                )
                db.execute(
                    delete(AuthAudit).where(
                        AuthAudit.occurred_at < now - timedelta(days=90)
                    )
                )
                db.add(
                    OAuthFlow(
                        state=digest(state),
                        nonce=digest(nonce),
                        binding=digest(binding),
                        verifier=self.flow_crypto.encrypt(verifier.encode()).decode(),
                        expires_at=now + FLOW_TTL,
                    )
                )
        if not configured:
            return RedirectResponse("/?signin=configuration", status_code=303)
        response = RedirectResponse(
            google.authorization_url(self.settings, state, nonce, verifier),
            status_code=303,
        )
        set_cookie(response, FLOW_COOKIE, binding, FLOW_TTL)
        return response

    def callback(self, request: Request) -> RedirectResponse:
        now = utc_now()
        params = request.query_params
        state, code = params.get("state", ""), params.get("code", "")
        binding = cookie(request, FLOW_COOKIE)
        with self.sessions.begin() as db:
            flow = None
            if (
                binding
                and TOKEN_FORMAT.fullmatch(state)
                and len(params.getlist("state")) == 1
            ):
                flow = db.scalar(
                    select(OAuthFlow)
                    .where(
                        OAuthFlow.state == digest(state),
                        OAuthFlow.binding == digest(binding),
                        OAuthFlow.expires_at > now,
                    )
                    .with_for_update()
                )
            if flow is None:
                permitted = rate_limit(db, "bad_callback", 120, now)
                if permitted:
                    audit(db, "callback_rejected")
            else:
                permitted = rate_limit(db, "exchange", 60, now)
                if permitted:
                    db.delete(flow)
        if not permitted:
            raise Problem(
                429, "rate_limited", "Too many sign-in attempts. Try again in a minute."
            )
        result = RedirectResponse("/?signin=denied", status_code=303)
        # An unrelated cross-site request must not disrupt an active browser flow.
        if flow is None:
            return result
        clear_cookie(result, FLOW_COOKIE)
        try:
            if (
                "error" in params
                or len(params.getlist("code")) != 1
                or not re.fullmatch(r"[!-~]{1,2048}", code)
            ):
                raise google.InvalidIdentity
            verifier = self.flow_crypto.decrypt(
                flow.verifier.encode(), ttl=int(FLOW_TTL.total_seconds())
            ).decode()
            claims = google.exchange(self.settings, code, verifier)
            subject, nonce = google.validate_claims(claims, self.settings.client_id)
            if not hmac.compare_digest(digest(nonce), flow.nonce):
                raise google.InvalidIdentity
        except (
            InvalidToken,
            google.InvalidIdentity,
            google.ProviderUnavailable,
        ) as exc:
            unavailable = isinstance(exc, google.ProviderUnavailable)
            with self.sessions.begin() as db:
                audit(
                    db, "provider_unavailable" if unavailable else "identity_rejected"
                )
            if unavailable:
                result.headers["Location"] = "/?signin=unavailable"
            return result
        token = token_urlsafe(32)
        with self.sessions.begin() as db:
            owner_id = db.scalar(
                select(Owner.id)
                .join(User, User.id == Owner.user_id)
                .where(Owner.kind == "private", User.subject == subject)
                .with_for_update(of=Owner)
            )
            if owner_id is None:
                audit(db, "account_denied")
                return result
            old_token = cookie(request, SESSION_COOKIE)
            if old_token:
                db.execute(
                    delete(BrowserSession).where(
                        BrowserSession.digest
                        == self.keyed_digest("session", old_token),
                        BrowserSession.owner_id == owner_id,
                    )
                )
            now = utc_now()
            db.add(
                BrowserSession(
                    digest=self.keyed_digest("session", token),
                    owner_id=owner_id,
                    idle_until=now + IDLE,
                    expires_at=now + ABSOLUTE,
                )
            )
            audit(db, "session_created")
        result.headers["Location"] = "/"
        set_cookie(result, SESSION_COOKIE, token, ABSOLUTE)
        return result

    def session_view(self, request: Request) -> dict[str, str]:
        _, token, expires = self.current_session(request)
        return {
            "account": "Google owner",
            "csrf_token": self.keyed_digest("csrf", token),
            "expires_at": expires.isoformat(),
        }

    def logout(self, request: Request) -> Response:
        _, token, _ = self.current_session(request, csrf=True)
        with self.sessions.begin() as db:
            if db.scalar(
                delete(BrowserSession)
                .where(BrowserSession.digest == self.keyed_digest("session", token))
                .returning(BrowserSession.digest)
            ):
                audit(db, "session_revoked")
        response = Response(status_code=204)
        clear_cookie(response, SESSION_COOKIE)
        return response

    def router(self) -> APIRouter:
        router = APIRouter()
        router.add_api_route("/api/v1/auth/login", self.login, methods=["POST"])
        router.add_api_route(CALLBACK_PATH, self.callback, methods=["GET"])
        router.add_api_route("/api/v1/session", self.session_view, methods=["GET"])
        router.add_api_route(
            "/api/v1/auth/logout", self.logout, methods=["POST"], status_code=204
        )
        return router
