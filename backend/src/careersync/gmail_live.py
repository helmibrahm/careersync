"""Owner-only Gmail connection, consent and manual synchronization."""

import hmac
import re
from dataclasses import replace
from datetime import datetime, timedelta
from secrets import token_urlsafe
from time import monotonic
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .auth import (
    FLOW_TTL,
    TOKEN_FORMAT,
    PrivateAuth,
    clear_cookie,
    cookie,
    digest,
    rate_limit,
    set_cookie,
)
from .gmail_google import (
    CALLBACK,
    ConsentRejected,
    CredentialError,
    Disconnected,
    GmailMailbox,
    GmailSettings,
    GoogleGmail,
    RateBoundReads,
    Reply,
    opaque,
)
from .gmail_live_models import GmailConnectFlow, GmailConnection, delete_imports
from .gmail_store import GmailStore, GmailSyncState, StaleSync
from .gmail_sync import (
    Criteria,
    ExpiredCheckpoint,
    ProviderProtocolError,
    RetryableProviderError,
    collect,
)
from .identity_models import BrowserSession, Owner, User
from .models import utc_now
from .service import Problem

COOKIE = "__Host-careersync-gmail"
CONNECT_RETURN = "/?gmail={status}#integrations"
RUN_TTL = timedelta(minutes=3)
REVOKE_TTL = timedelta(seconds=45)


type ConnectionStatus = Literal[
    "not_configured",
    "not_connected",
    "connecting",
    "connected",
    "synchronising",
    "sync_failed",
    "reconnect_required",
    "disconnected",
]


class ConnectionView(BaseModel):
    status: ConnectionStatus
    last_success_at: datetime | None = None
    processed: int = 0
    added: int = 0
    error: str | None = None
    revocation: str | None = None
    can_disconnect: bool = False
    can_delete: bool = False
    can_connect: bool = False


class Authorization(BaseModel):
    authorization_url: str


class SyncResult(BaseModel):
    added: int
    processed: int
    recovered: bool


def open_grant(row: GmailConnection | None, now: datetime) -> bool:
    return bool(
        row
        and row.refresh_ciphertext
        and not row.disconnected
        and not row.reconnect
        and (row.refresh_until is None or row.refresh_until > now)
    )


def ready(row: GmailConnection | None, now: datetime) -> bool:
    return bool(row and row.connect_until and row.connect_until > now)


def revoking(row: GmailConnection | None, now: datetime) -> bool:
    return bool(row and row.revoke_until and row.revoke_until > now)


def removal_required(row: GmailConnection | None) -> bool:
    return bool(row and row.revocation == "unconfirmed")


def require_live(row: GmailConnection | None) -> GmailConnection:
    if row is None:
        raise Disconnected
    return row


def lock(db: Session, owner: UUID) -> GmailStore:
    store = GmailStore(db, owner)
    store.lock_owner()
    return store


class GmailLive:
    def __init__(self, auth: PrivateAuth, settings: GmailSettings | None) -> None:
        self.auth = auth
        self.settings = settings
        self.sessions = auth.sessions

    def google(self) -> GoogleGmail:
        if self.settings is None:
            raise Problem(
                503, "gmail_not_configured", "Gmail is not configured on this server."
            )
        return GoogleGmail(self.settings)

    def connected(self, db: Session, owner: UUID) -> bool:
        return self.settings is not None and open_grant(
            db.get(GmailConnection, owner), utc_now()
        )

    def view(self, request: Request) -> ConnectionView:
        owner, _, _ = self.auth.current_session(request)
        now = utc_now()
        with self.sessions() as db:
            row = db.get(GmailConnection, owner)
            state = db.get(GmailSyncState, owner)
            connected = open_grant(row, now)
            status: ConnectionStatus
            error = row.error if row else None
            if self.settings is None:
                status = "not_configured"
            elif ready(row, now):
                status = "connecting"
            elif row and row.disconnected:
                status = "disconnected"
            elif row and row.refresh_ciphertext and not connected:
                status = "reconnect_required"
            elif not connected or row is None:
                status = "not_connected"
            elif row.run_until and row.run_until > now:
                status = "synchronising"
            elif row.run_id or row.error:
                status = "sync_failed"
                error = error or "sync_interrupted"
            else:
                status = "connected"
            return ConnectionView(
                status=status,
                last_success_at=state.updated_at if state else None,
                processed=row.processed if row else 0,
                added=row.added if row else 0,
                error=error,
                revocation="pending"
                if revoking(row, now)
                else None
                if ready(row, now)
                else row.revocation
                if row
                else None,
                can_disconnect=bool(
                    (row and row.refresh_ciphertext) or ready(row, now)
                ),
                can_delete=bool(
                    state
                    and not (row and row.refresh_ciphertext)
                    and not ready(row, now)
                ),
                can_connect=bool(
                    self.settings
                    and not (
                        connected
                        or ready(row, now)
                        or revoking(row, now)
                        or removal_required(row)
                    )
                ),
            )

    def connect(self, request: Request, response: Response) -> Authorization:
        owner, session, _ = self.auth.current_session(request, csrf=True)
        config = self.google().config
        if request.headers.getlist("host") != [config.origin.removeprefix("https://")]:
            raise Problem(
                400,
                "gmail_origin_invalid",
                "Use the configured Gmail connection origin.",
            )
        state, browser, nonce, verifier = (token_urlsafe(32) for _ in range(4))
        now, attempt = utc_now(), uuid4()
        with self.sessions.begin() as db:
            lock(db, owner)
            row = db.get(GmailConnection, owner)
            if removal_required(row):
                raise Problem(
                    409,
                    "gmail_remove_grant",
                    "Confirm removal of the old Google grant before reconnecting.",
                )
            if open_grant(row, now) or ready(row, now) or revoking(row, now):
                raise Problem(
                    409,
                    "gmail_busy",
                    "A Gmail connection is already active or in progress.",
                )
            if not rate_limit(db, "gmail_connect", 10, now):
                raise Problem(429, "gmail_busy", "Wait a minute before trying again.")
            if row is None:
                row = GmailConnection(owner_id=owner)
                db.add(row)
                db.flush()
            db.execute(
                delete(GmailConnectFlow).where(GmailConnectFlow.owner_id == owner)
            )
            row.connect_id, row.connect_until = attempt, now + FLOW_TTL
            row.error = None
            db.add(
                GmailConnectFlow(
                    owner_id=owner,
                    attempt=attempt,
                    session_digest=self.auth.keyed_digest("session", session),
                    state_digest=digest(state),
                    browser_digest=digest(browser),
                    nonce_digest=digest(nonce),
                    verifier=config.seal(owner, f"verifier:{attempt}", verifier),
                    expires_at=now + FLOW_TTL,
                )
            )
        set_cookie(response, COOKIE, browser, FLOW_TTL)
        return Authorization(
            authorization_url=config.authorization_url(state, nonce, verifier)
        )

    def callback(self, request: Request) -> Response:
        provider = self.google()
        config = provider.config
        if (
            request.headers.getlist("host") != [config.origin.removeprefix("https://")]
            or request.url.scheme != "https"
            or request.scope.get("root_path", "") != ""
            or request.scope.get("raw_path") != CALLBACK.encode()
        ):
            raise bad_flow()
        owner, session, _ = self.auth.current_session(request)
        session_digest = self.auth.keyed_digest("session", session)
        params = request.query_params
        values, browser = params.getlist("state"), cookie(request, COOKIE)
        if len(values) != 1 or not TOKEN_FORMAT.fullmatch(values[0]) or not browser:
            raise bad_flow()
        now = utc_now()
        with self.sessions.begin() as db:
            lock(db, owner)
            row = db.get(GmailConnection, owner)
            flow = db.get(GmailConnectFlow, owner)
            if (
                row is None
                or flow is None
                or row.connect_id != flow.attempt
                or flow.expires_at <= now
                or not ready(row, now)
                or not all(
                    hmac.compare_digest(actual, expected)
                    for actual, expected in (
                        (flow.state_digest, digest(values[0])),
                        (flow.browser_digest, digest(browser)),
                        (flow.session_digest, session_digest),
                    )
                )
            ):
                raise bad_flow()
            db.delete(flow)  # Commit consumption before any Google call.
            row.connect_until = now + REVOKE_TTL
            # If the process dies after Google issues the grant but before
            # committing our validation, require out-of-band removal.
            row.revocation = "unconfirmed"
        result = RedirectResponse(
            CONNECT_RETURN.format(status="failed"), status_code=303
        )
        clear_cookie(result, COOKIE)
        with self.sessions.begin() as db:
            lock(db, owner)
            row = db.get(GmailConnection, owner)
            if (
                row is None
                or row.connect_id != flow.attempt
                or not ready(row, utc_now())
            ):
                return result
            row.connect_id = row.connect_until = None
            row.revocation = None
            code = params.getlist("code")
            subject = db.scalar(
                select(User.subject)
                .join(Owner, Owner.user_id == User.id)
                .where(Owner.id == owner, Owner.kind == "private")
            )
            try:
                if (
                    "error" in params
                    or len(code) != 1
                    or not re.fullmatch(r"[!-~]{1,2048}", code[0])
                    or not subject
                    or not self.session_is_active(db, owner, session_digest)
                ):
                    raise CredentialError
                verifier = config.open(owner, f"verifier:{flow.attempt}", flow.verifier)
                token = provider.exchange(code[0], verifier, flow.nonce_digest, subject)
                if not token.refresh:
                    raise CredentialError
                if not self.session_is_active(db, owner, session_digest, final=True):
                    row.revocation = (
                        "confirmed" if provider.revoke(token.refresh) else "unconfirmed"
                    )
                    raise CredentialError
            except ConsentRejected as exc:
                row.revocation = "confirmed" if exc.confirmed else "unconfirmed"
                row.error = "connection_failed"
                return result
            except CredentialError, ProviderProtocolError, RetryableProviderError:
                row.error = "connection_failed"
                return result
            row.refresh_ciphertext = config.seal(owner, "refresh", token.refresh)
            row.refresh_until = (
                utc_now() + timedelta(seconds=token.refresh_expires)
                if token.refresh_expires
                else None
            )
            row.disconnected = row.reconnect = False
            row.error = row.revocation = None
        result.headers["Location"] = CONNECT_RETURN.format(status="connected")
        return result

    @staticmethod
    def session_is_active(
        db: Session, owner: UUID, key: str, *, final: bool = False
    ) -> bool:
        now = utc_now()
        query = select(BrowserSession.digest).where(
            BrowserSession.digest == key,
            BrowserSession.owner_id == owner,
            BrowserSession.expires_at > now,
            BrowserSession.idle_until > now,
        )
        return db.scalar(query.with_for_update() if final else query) is not None

    def disconnect(self, request: Request) -> ConnectionView:
        owner, _, _ = self.auth.current_session(request, csrf=True)
        config = self.settings
        now, attempt = utc_now(), uuid4()
        with self.sessions.begin() as db:
            lock(db, owner)
            row = db.get(GmailConnection, owner)
            if row is None:
                raise Problem(
                    409,
                    "gmail_not_connected",
                    "There is no Gmail connection to disconnect.",
                )
            envelope = row.refresh_ciphertext
            if not row.disconnected or envelope or row.connect_id is not None:
                # A consumed callback already recorded revocation as uncertain.
                # Cancelling before callback consumption does not create a grant.
                if envelope:
                    row.revocation = "unconfirmed"
                row.disconnected = True
                row.reconnect = False
                row.connect_id = row.connect_until = row.run_id = row.run_until = None
                row.refresh_ciphertext = row.refresh_until = row.error = None
                db.execute(
                    delete(GmailConnectFlow).where(GmailConnectFlow.owner_id == owner)
                )
                if envelope and config:
                    row.revoke_id, row.revoke_until = attempt, now + REVOKE_TTL
        if envelope and config:
            try:
                confirmed = GoogleGmail(config).revoke(
                    config.open(owner, "refresh", envelope)
                )
            except CredentialError:
                confirmed = False
            with self.sessions.begin() as db:
                lock(db, owner)
                row = db.get(GmailConnection, owner)
                if row and row.revoke_id == attempt:
                    row.revocation = "confirmed" if confirmed else "unconfirmed"
                    row.revoke_id = row.revoke_until = None
        return self.view(request)

    def purge(self, request: Request) -> Response:
        owner, _, _ = self.auth.current_session(request, csrf=True)
        with self.sessions.begin() as db:
            lock(db, owner)
            row = db.get(GmailConnection, owner)
            if row and (row.refresh_ciphertext or ready(row, utc_now())):
                raise Problem(
                    409,
                    "gmail_disconnect_first",
                    "Disconnect Gmail before deleting imported data.",
                )
            delete_imports(db, owner)
            if row:
                row.processed = row.added = 0
                db.execute(
                    delete(GmailConnectFlow).where(GmailConnectFlow.owner_id == owner)
                )
        return Response(status_code=204)

    def confirm_removal(self, request: Request) -> ConnectionView:
        owner, _, _ = self.auth.current_session(request, csrf=True)
        with self.sessions.begin() as db:
            lock(db, owner)
            row = db.get(GmailConnection, owner)
            now = utc_now()
            if (
                row is None
                or not removal_required(row)
                or revoking(row, now)
                or ready(row, now)
                or open_grant(row, now)
            ):
                raise Problem(
                    409,
                    "gmail_remove_unavailable",
                    "There is no pending manual grant removal to confirm.",
                )
            row.revocation = "manual"  # Owner attestation, not a Google response.
            row.revoke_id = row.revoke_until = None
        return self.view(request)

    def run_row(self, db: Session, owner: UUID, run: UUID) -> GmailConnection:
        row = require_live(db.get(GmailConnection, owner))
        now = utc_now()
        if (
            row.run_id != run
            or not row.run_until
            or row.run_until <= now
            or not open_grant(row, now)
        ):
            raise Disconnected
        return row

    def sync(self, request: Request) -> SyncResult:
        owner, _, _ = self.auth.current_session(request, touch=True, csrf=True)
        provider = self.google()
        config = provider.config
        now, run = utc_now(), uuid4()
        with self.sessions.begin() as db:
            store = lock(db, owner)
            row = db.get(GmailConnection, owner)
            if row is None or not open_grant(row, now):
                raise Problem(
                    409, "gmail_not_connected", "Connect Gmail before synchronising."
                )
            if row.run_until and row.run_until > now:
                raise Problem(409, "gmail_busy", "A Gmail sync is already running.")
            if not rate_limit(db, "gmail_sync", 6, now):
                raise Problem(429, "gmail_busy", "Wait a minute before syncing again.")
            row.run_id, row.run_until, row.error = run, now + RUN_TTL, None
            expected = store.checkpoint()

        def refresh() -> tuple[str, float]:
            # Serialize replacement persistence with disconnect; no access-token storage.
            with self.sessions.begin() as db:
                lock(db, owner)
                row = self.run_row(db, owner, run)
                envelope = row.refresh_ciphertext
                if not envelope:
                    raise CredentialError
                token = provider.refresh(
                    opaque(config.open(owner, "refresh", envelope))
                )
                if token.refresh:
                    row.refresh_ciphertext = config.seal(
                        owner, "refresh", token.refresh
                    )
                if token.refresh_expires:
                    row.refresh_until = utc_now() + timedelta(
                        seconds=token.refresh_expires
                    )
                return token.access, monotonic() + token.expires

        access, expires = "", 0.0
        retried_auth = False

        def get(path: str, params: dict[str, str]) -> Reply:
            nonlocal access, expires, retried_auth
            if not access or monotonic() + 15 >= expires:
                access, expires = refresh()
            with self.sessions() as db:
                self.run_row(db, owner, run)
            reply = provider.get(access, path, params)
            if reply.status == 401:
                if retried_auth:
                    raise CredentialError
                retried_auth = True
                access, expires = refresh()
                with self.sessions() as db:
                    self.run_row(db, owner, run)
                reply = provider.get(access, path, params)
                if reply.status == 401:
                    raise CredentialError
            return reply

        try:
            criteria = Criteria(now)
            mailbox = GmailMailbox(RateBoundReads(get), criteria)

            def after_anchor() -> Criteria:
                # Search and metadata share a cutoff taken after the anchor so
                # mail already covered by that anchor is eligible for search.
                mailbox.criteria = Criteria(utc_now())
                return mailbox.criteria

            try:
                result = collect(
                    mailbox, expected, criteria, backfill_criteria=after_anchor
                )
            except ExpiredCheckpoint:
                # A dormant mailbox's latest message can itself carry a stale
                # history ID. Try its current profile once; never commit an
                # anchor that history.list did not accept.
                mailbox.profile_anchor = True
                result = replace(
                    collect(mailbox, None, criteria, backfill_criteria=after_anchor),
                    recovered=expected is not None,
                )
            result = replace(
                result,
                proposals=tuple(
                    replace(
                        item,
                        message_id=config.identifier(owner, "message", item.message_id),
                        thread_id=config.identifier(owner, "thread", item.thread_id),
                    )
                    for item in result.proposals
                ),
                deleted_ids=tuple(
                    config.identifier(owner, "message", item)
                    for item in result.deleted_ids
                ),
            )
            with self.sessions.begin() as db:
                store = lock(db, owner)
                row = self.run_row(db, owner, run)
                added = store.apply(expected, result, now=mailbox.criteria.until)
                row.processed, row.added = mailbox.processed, added
                row.run_id = row.run_until = None
            return SyncResult(
                added=added, processed=mailbox.processed, recovered=result.recovered
            )
        except (
            CredentialError,
            Disconnected,
            ExpiredCheckpoint,
            ProviderProtocolError,
            RetryableProviderError,
            StaleSync,
        ) as exc:
            reconnect = isinstance(exc, CredentialError)
            cancelled = isinstance(exc, Disconnected)
            with self.sessions.begin() as db:
                lock(db, owner)
                row = db.get(GmailConnection, owner)
                if row and row.run_id == run:
                    row.run_id = row.run_until = None
                    row.reconnect = reconnect
                    row.error = "reconnect_required" if reconnect else "sync_failed"
            if cancelled:
                raise Problem(
                    409, "gmail_sync_cancelled", "Gmail sync was interrupted."
                ) from None
            if reconnect:
                raise Problem(
                    409,
                    "gmail_reconnect_required",
                    "Gmail authorization is no longer usable. Reconnect Gmail.",
                ) from None
            raise Problem(
                503,
                "gmail_sync_failed",
                "Gmail could not be synchronised. The checkpoint was not advanced.",
            ) from None

    def router(self) -> APIRouter:
        router = APIRouter(prefix="/api/v1/gmail")
        router.add_api_route("/connection", self.view, methods=["GET"])
        router.add_api_route("/connect", self.connect, methods=["POST"])
        router.add_api_route("/callback", self.callback, methods=["GET"])
        router.add_api_route("/sync", self.sync, methods=["POST"])
        router.add_api_route("/disconnect", self.disconnect, methods=["POST"])
        router.add_api_route("/confirm-removal", self.confirm_removal, methods=["POST"])
        router.add_api_route(
            "/delete-imports", self.purge, methods=["POST"], status_code=204
        )
        return router


def bad_flow() -> Problem:
    return Problem(
        400,
        "gmail_consent_invalid",
        "This Gmail consent attempt is invalid or expired. Return to Integrations to try again.",
    )
