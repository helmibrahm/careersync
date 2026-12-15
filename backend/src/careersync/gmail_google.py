"""Google Gmail transport, OAuth and read-only mailbox adapter."""

import base64
import hashlib
import hmac
import json
import os
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from email.message import Message as HeaderMessage
from html.parser import HTMLParser
from secrets import token_bytes
from time import monotonic, sleep
from typing import Literal, cast
from urllib.parse import urlencode
from uuid import UUID

import requests
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from . import google_identity as google
from .auth_config import PrivateSettings, secret
from .gmail_sync import (
    ID,
    Criteria,
    ExpiredCheckpoint,
    HistoryPage,
    IdPage,
    Message,
    ProviderProtocolError,
    RetryableProviderError,
)

GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me"
REVOKE = "https://oauth2.googleapis.com/revoke"
CALLBACK = "/api/v1/gmail/callback"
READONLY = "https://www.googleapis.com/auth/gmail.readonly"
SCOPES = frozenset({READONLY, "openid", "email"})
TERMS = (
    "application",
    "interview",
    "recruitment",
    "assessment",
    "job offer",
    "rejection",
    "temu duga",
    "temuduga",
    "permohonan",
    "penilaian",
    "tawaran",
    "candidacy",
    "next steps",
)
OPAQUE = re.compile(r"[!-~]{1,8192}")
CURSOR = re.compile(r"[0-9]{1,20}")
MAX_TEXT = 24000
MAX_RESPONSE = 2 * 1024 * 1024


class CredentialError(Exception):
    """Credential unusable; no upstream details are safe to expose."""


class ConsentRejected(CredentialError):
    def __init__(self, confirmed: bool) -> None:
        self.confirmed = confirmed


class Disconnected(Exception):
    """Connection generation was invalidated during this run."""


@dataclass(frozen=True)
class GmailSettings:
    origin: str
    client_id: str
    client_secret: str = field(repr=False)
    key: bytes = field(repr=False)
    id_key: bytes = field(repr=False)

    @property
    def redirect_uri(self) -> str:
        return self.origin + CALLBACK

    def aad(self, owner: UUID, purpose: str) -> bytes:
        return f"careersync:gmail:private:v1:{self.redirect_uri}:{self.client_id}:{owner}:{purpose}".encode()

    def seal(self, owner: UUID, purpose: str, value: str) -> str:
        nonce = token_bytes(12)
        encrypted = AESGCM(self.key).encrypt(
            nonce, value.encode(), self.aad(owner, purpose)
        )
        return "v1." + base64.urlsafe_b64encode(nonce + encrypted).decode()

    def open(self, owner: UUID, purpose: str, envelope: str) -> str:
        try:
            if not envelope.startswith("v1.") or len(envelope) > 12000:
                raise ValueError
            raw = base64.b64decode(envelope[3:], altchars=b"-_", validate=True)
            return (
                AESGCM(self.key)
                .decrypt(raw[:12], raw[12:], self.aad(owner, purpose))
                .decode()
            )
        except ValueError, InvalidTag:
            raise CredentialError from None

    def identifier(self, owner: UUID, kind: str, value: str) -> str:
        message = f"careersync:gmail:private:dedupe:v1:{owner}:{kind}:{value}"
        return hmac.new(self.id_key, message.encode(), hashlib.sha256).hexdigest()

    def authorization_url(self, state: str, nonce: str, verifier: str) -> str:
        digest = hashlib.sha256(verifier.encode()).digest()
        return (
            google.AUTHORIZE
            + "?"
            + urlencode(
                {
                    "client_id": self.client_id,
                    "redirect_uri": self.redirect_uri,
                    "response_type": "code",
                    "scope": "openid email " + READONLY,
                    "include_granted_scopes": "false",
                    "access_type": "offline",
                    "prompt": "consent select_account",
                    "state": state,
                    "nonce": nonce,
                    "code_challenge_method": "S256",
                    "code_challenge": base64.urlsafe_b64encode(digest)
                    .decode()
                    .rstrip("="),
                }
            )
        )


def gmail_settings(auth: PrivateSettings) -> GmailSettings | None:
    if not any(name.startswith("CAREERSYNC_GMAIL_") for name in os.environ):
        return None
    try:
        client = os.getenv("CAREERSYNC_GMAIL_CLIENT_ID", "")
        client_secret = secret("CAREERSYNC_GMAIL_CLIENT_SECRET")
        if (
            not re.fullmatch(
                r"[A-Za-z0-9_-]{1,200}\.apps\.googleusercontent\.com", client
            )
            or client == auth.client_id
            or client_secret == auth.client_secret
            or not re.fullmatch(r"[!-~]{16,512}", client_secret)
        ):
            raise ValueError
        keys: list[bytes] = []
        for name in ("CAREERSYNC_GMAIL_KEY", "CAREERSYNC_GMAIL_ID_KEY"):
            raw = secret(name)
            if not re.fullmatch(r"[a-fA-F0-9]{64}", raw):
                raise ValueError
            key = bytes.fromhex(raw)
            if len(set(key)) < 2 or key in [auth.key, *keys]:
                raise ValueError
            keys.append(key)
        return GmailSettings(auth.origin, client, client_secret, keys[0], keys[1])
    except ValueError, OSError:
        raise RuntimeError(
            "Invalid or incomplete Gmail integration configuration"
        ) from None


# Only fixed Google HTTPS destinations are reachable. Never follow redirects,
# trust ambient proxy credentials, or include upstream payloads in errors.
@dataclass(frozen=True)
class Reply:
    status: int
    document: dict[str, object] = field(repr=False)
    retry_after: str = ""


def request_google(
    method: str,
    url: str,
    *,
    params: dict[str, str] | None = None,
    data: dict[str, str] | None = None,
    access: str | None = None,
) -> Reply:
    deadline = monotonic() + 8
    try:
        with requests.Session() as session:
            session.trust_env = False
            with session.request(
                method,
                url,
                params=params,
                data=data,
                headers={"Authorization": "Bearer " + access} if access else None,
                timeout=(3, 4),
                allow_redirects=False,
                stream=True,
            ) as response:
                if response.status_code not in (200, 400, 403):
                    return Reply(
                        response.status_code,
                        {},
                        response.headers.get("Retry-After", ""),
                    )
                if url == REVOKE:
                    return Reply(response.status_code, {})
                body = bytearray()
                for chunk in response.iter_content(chunk_size=8192):
                    body.extend(chunk)
                    if len(body) > MAX_RESPONSE:
                        raise ProviderProtocolError
                    if monotonic() >= deadline:
                        raise RetryableProviderError
                return Reply(
                    response.status_code,
                    obj(json.loads(body)),
                    response.headers.get("Retry-After", ""),
                )
    except requests.RequestException:
        raise RetryableProviderError from None
    except ValueError, RecursionError:
        raise ProviderProtocolError from None


def obj(value: object) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ProviderProtocolError
    return cast(dict[str, object], value)


def array(value: object) -> list[object]:
    if not isinstance(value, list):
        raise ProviderProtocolError
    return cast(list[object], value)


def string(value: object) -> str:
    if not isinstance(value, str):
        raise ProviderProtocolError
    return value


def opaque(value: object) -> str:
    if not isinstance(value, str) or not OPAQUE.fullmatch(value):
        raise CredentialError
    return value


def seconds(value: object, upper: int) -> int:
    if not isinstance(value, int) or isinstance(value, bool) or not 1 <= value <= upper:
        raise CredentialError
    return value


@dataclass(frozen=True)
class Token:
    access: str = field(repr=False)
    expires: int
    refresh: str | None = field(repr=False)
    refresh_expires: int | None


def token_response(reply: Reply, *, initial: bool) -> Token:
    body = reply.document
    if reply.status == 400 and body.get("error") in (
        "invalid_grant",
        "invalid_scope",
        "admin_policy_enforced",
    ):
        raise CredentialError
    if reply.status != 200:
        raise RetryableProviderError
    if body.get("token_type") != "Bearer":
        raise CredentialError
    if initial or "scope" in body:
        grant = body.get("scope")
        if not isinstance(grant, str) or not re.fullmatch(r"[ -~]{1,1024}", grant):
            raise CredentialError
        # Preserve OAuth's case-sensitive scope names; Google can canonicalize email.
        received = {
            "email" if s == "https://www.googleapis.com/auth/userinfo.email" else s
            for s in grant.split()
        }
        if received != SCOPES:
            raise CredentialError
    return Token(
        opaque(body.get("access_token")),
        seconds(body.get("expires_in"), 86400),
        opaque(body["refresh_token"]) if "refresh_token" in body else None,
        seconds(body["refresh_token_expires_in"], 315360000)
        if "refresh_token_expires_in" in body
        else None,
    )


class GoogleGmail:
    def __init__(self, config: GmailSettings) -> None:
        self.config = config

    def exchange(
        self, code: str, verifier: str, nonce_hash: str, subject: str
    ) -> Token:
        try:
            reply = self.token_request(
                {
                    "grant_type": "authorization_code",
                    "code": code,
                    "code_verifier": verifier,
                    "redirect_uri": self.config.redirect_uri,
                }
            )
        except ProviderProtocolError, RetryableProviderError:
            # The provider might have issued a grant before the response failed.
            raise ConsentRejected(False) from None
        if reply.status != 200:
            if reply.status in {400, 401, 403}:
                raise CredentialError
            raise ConsentRejected(False)
        try:
            return self.validate_grant(reply, nonce_hash, subject)
        except CredentialError, ProviderProtocolError, RetryableProviderError:
            # Never persist or use a rejected grant. Attempt cleanup even if
            # scope or identity validation failed before we parsed the token.
            for name in ("refresh_token", "access_token"):
                candidate = reply.document.get(name)
                if isinstance(candidate, str) and OPAQUE.fullmatch(candidate):
                    raise ConsentRejected(self.revoke(candidate)) from None
            raise ConsentRejected(False) from None

    def validate_grant(self, reply: Reply, nonce_hash: str, subject: str) -> Token:
        token = token_response(reply, initial=True)
        if token.refresh is None:
            raise CredentialError
        signed = opaque(reply.document.get("id_token"))
        certs = request_google("GET", google.CERTIFICATES)
        if certs.status != 200:
            raise RetryableProviderError
        try:
            claims = google.verify_signed_token(
                signed, certs.document, self.config.client_id
            )
            verified, nonce = google.validate_claims(claims, self.config.client_id)
        except google.InvalidIdentity:
            raise CredentialError from None
        email = claims.get("email")
        access_hash = (
            base64.urlsafe_b64encode(
                hashlib.sha256(token.access.encode("ascii")).digest()[:16]
            )
            .decode()
            .rstrip("=")
        )
        reported_hash = claims.get("at_hash")
        if (
            verified != subject
            or not hmac.compare_digest(
                hashlib.sha256(nonce.encode()).hexdigest(), nonce_hash
            )
            or claims.get("email_verified") is not True
            or not isinstance(email, str)
            or not 1 <= len(email) <= 254
            or (
                "at_hash" in claims
                and (not isinstance(reported_hash, str) or reported_hash != access_hash)
            )
        ):
            raise CredentialError
        profile = self.get(token.access, "/profile", {"fields": "emailAddress"})
        address = profile.document.get("emailAddress")
        if (
            profile.status != 200
            or not isinstance(address, str)
            or address.casefold() != email.casefold()
        ):
            raise CredentialError
        return token

    def token_request(self, data: dict[str, str]) -> Reply:
        return request_google(
            "POST",
            google.TOKEN,
            data={
                **data,
                "client_id": self.config.client_id,
                "client_secret": self.config.client_secret,
            },
        )

    def refresh(self, refresh: str) -> Token:
        return token_response(
            self.token_request(
                {"grant_type": "refresh_token", "refresh_token": refresh}
            ),
            initial=False,
        )

    def revoke(self, refresh: str) -> bool:
        try:
            return request_google("POST", REVOKE, data={"token": refresh}).status == 200
        except ProviderProtocolError, RetryableProviderError:
            return False

    def get(self, access: str, path: str, params: dict[str, str]) -> Reply:
        if path not in {"/profile", "/messages", "/history"} and not (
            path.startswith("/messages/")
            and ID.fullmatch(path.removeprefix("/messages/"))
        ):
            raise ProviderProtocolError
        return request_google("GET", GMAIL + path, params=params, access=access)


class PlainHTML(HTMLParser):
    hidden = frozenset(
        {"script", "style", "template", "head", "svg", "noscript", "iframe", "object"}
    )
    breaks = frozenset({"br", "div", "p", "tr", "li", "section", "blockquote"})

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.suppressed: list[str] = []
        self.text: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in self.hidden:
            self.suppressed.append(tag)
        elif not self.suppressed and tag in self.breaks:
            self.text.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if self.suppressed and self.suppressed[-1] == tag:
            self.suppressed.pop()
        elif not self.suppressed and tag in self.breaks:
            self.text.append("\n")

    def handle_data(self, data: str) -> None:
        if not self.suppressed:
            self.text.append(data)


def headers(part: dict[str, object]) -> dict[str, str]:
    return {
        string(row.get("name")).lower(): string(row.get("value"))
        for row in map(obj, array(part.get("headers", [])))
    }


def extract_text(payload: dict[str, object]) -> str:
    remaining = 128

    def walk(part: dict[str, object], depth: int) -> tuple[str, str]:
        nonlocal remaining
        remaining -= 1
        if depth > 12 or remaining < 0:
            return "", ""
        fields = headers(part)
        disposition = (
            fields.get("content-disposition", "").partition(";")[0].strip().lower()
        )
        if part.get("filename") or disposition not in {"", "inline"}:
            return "", ""
        mime = part.get("mimeType")
        if not isinstance(mime, str):
            return "", ""
        if mime.startswith("multipart/"):
            parts = array(part.get("parts", []))
            if mime == "multipart/related":
                parts = parts[:1]  # Skip related inline resources.
            choices = [
                walk(obj(child), depth + 1) for child in parts[:128] if remaining > 0
            ]
            if mime == "multipart/alternative":
                return (
                    next((p for p, _ in choices if p.strip()), ""),
                    next((h for _, h in choices if h.strip()), ""),
                )
            return ("\n".join(p or h for p, h in choices if p or h)[:MAX_TEXT], "")
        if mime not in {"text/plain", "text/html"}:
            return "", ""
        body = obj(part.get("body", {}))
        data = body.get("data")
        if body.get("attachmentId") or not isinstance(data, str) or len(data) > 131072:
            return "", ""
        try:
            raw = base64.b64decode(
                data + "=" * (-len(data) % 4), altchars=b"-_", validate=True
            )
        except ValueError:
            return "", ""
        # Restrict codec names to ordinary text charsets; never run arbitrary codecs.
        charset = HeaderMessage()
        charset["Content-Type"] = fields.get("content-type", "text/plain")
        encoding = charset.get_content_charset() or "utf-8"
        if encoding not in {
            "utf-8",
            "us-ascii",
            "iso-8859-1",
            "windows-1252",
            "utf-16",
            "utf-16le",
            "utf-16be",
        }:
            encoding = "utf-8"
        text = raw.decode(encoding, errors="replace")[:MAX_TEXT]
        if mime == "text/plain":
            return text, ""
        parser = PlainHTML()
        try:
            parser.feed(text)
            parser.close()
        except ValueError, AssertionError:
            return "", ""
        return "", "".join(parser.text)

    plain, html = walk(payload, 0)
    return (plain if plain.strip() else html)[:MAX_TEXT]


def history_id(value: object) -> str:
    result = string(value)
    if not CURSOR.fullmatch(result):
        raise ProviderProtocolError
    return result


class GmailMailbox:
    def __init__(
        self, get: Callable[[str, dict[str, str]], Reply], criteria: Criteria
    ) -> None:
        self.get = get
        self.criteria = criteria
        self.processed = 0
        self.profile_anchor = False

    def anchor(self) -> str:
        # The Gmail REST contract recommends the latest message's history ID.
        # An empty mailbox has no message; use the profile as a candidate and
        # only commit it if the subsequent terminal history request accepts it.
        page = (
            {}
            if self.profile_anchor
            else self.read("/messages", {"maxResults": "1", "fields": "messages(id)"})
        )
        rows = array(page.get("messages", []))
        if not rows:
            return history_id(
                self.read("/profile", {"fields": "historyId"}).get("historyId")
            )
        identifier = string(obj(rows[0]).get("id"))
        if not ID.fullmatch(identifier):
            raise ProviderProtocolError
        return history_id(
            self.read(
                "/messages/" + identifier, {"format": "minimal", "fields": "historyId"}
            ).get("historyId")
        )

    def read(self, path: str, params: dict[str, str]) -> dict[str, object]:
        reply = self.get(path, params)
        if reply.status != 200:
            raise ProviderProtocolError
        return reply.document

    def search(self, criteria: Criteria, token: str | None) -> IdPage:
        clauses = " ".join(f'subject:"{term}"' for term in TERMS)
        query = f"after:{int(criteria.since.timestamp()) - 1} before:{int(criteria.until.timestamp()) + 1} {{in:inbox in:sent}} {{{clauses}}}"
        params = {
            "q": query,
            "maxResults": "100",
            "fields": "messages(id),nextPageToken",
        }
        if token:
            params["pageToken"] = token
        page = self.read("/messages", params)
        return IdPage(
            tuple(
                string(obj(row).get("id")) for row in array(page.get("messages", []))
            ),
            next_page(page),
        )

    def history(self, checkpoint: str, token: str | None) -> HistoryPage:
        params = {
            "startHistoryId": history_id(checkpoint),
            "maxResults": "100",
            "fields": "history(messagesAdded(message(id)),messagesDeleted(message(id)),labelsAdded(message(id),labelIds)),historyId,nextPageToken",
        }
        if token:
            params["pageToken"] = token
        reply = self.get("/history", params)
        if reply.status == 404:
            raise ExpiredCheckpoint
        if reply.status != 200:
            raise ProviderProtocolError
        added: list[str] = []
        deleted: list[str] = []
        for history in map(obj, array(reply.document.get("history", []))):
            for key, target in (
                ("messagesAdded", added),
                ("messagesDeleted", deleted),
                ("labelsAdded", added),
            ):
                for event in map(obj, array(history.get(key, []))):
                    if key == "labelsAdded" and not any(
                        label in {"INBOX", "SENT"}
                        for label in map(string, array(event.get("labelIds", [])))
                    ):
                        continue
                    target.append(string(obj(event.get("message")).get("id")))
        page = next_page(reply.document)
        terminal = (
            None if page is not None else history_id(reply.document.get("historyId"))
        )
        if terminal is not None and int(terminal) < int(checkpoint):
            raise ProviderProtocolError
        return HistoryPage(tuple(added), tuple(deleted), terminal, page)

    def message(self, identifier: str) -> Message | None:
        if not ID.fullmatch(identifier):
            raise ProviderProtocolError
        path = "/messages/" + identifier
        reply = self.get(
            path,
            {
                "format": "metadata",
                "metadataHeaders": "Subject",
                "fields": "id,threadId,internalDate,labelIds,payload(headers)",
            },
        )
        if reply.status == 404:
            return None
        if reply.status != 200 or reply.document.get("id") != identifier:
            raise ProviderProtocolError
        metadata = reply.document
        labels = set(map(string, array(metadata.get("labelIds", []))))
        if labels & {"DRAFT", "SPAM", "TRASH"} or not labels & {"INBOX", "SENT"}:
            return None
        thread = string(metadata.get("threadId"))
        stamp = string(metadata.get("internalDate"))
        if not ID.fullmatch(thread) or not re.fullmatch(r"[0-9]{1,15}", stamp):
            raise ProviderProtocolError
        try:
            received = datetime.fromtimestamp(int(stamp) / 1000, UTC)
        except ValueError, OSError, OverflowError:
            raise ProviderProtocolError from None
        if received > self.criteria.until:
            raise ProviderProtocolError
        if received <= self.criteria.since:
            return None
        subject = headers(obj(metadata.get("payload", {}))).get("subject", "")[:1000]
        if not any(term in subject.casefold() for term in TERMS):
            return None
        # Gmail's FULL JSON may include inline body bytes. Never request RAW,
        # attachment endpoints or external resources; parse only safe text parts.
        reply = self.get(path, {"format": "full", "fields": "id,payload"})
        if reply.status == 404:
            return None
        if reply.status != 200 or reply.document.get("id") != identifier:
            raise ProviderProtocolError
        self.processed += 1
        direction: Literal["incoming", "sent"] = (
            "sent" if "SENT" in labels else "incoming"
        )
        return Message(
            identifier,
            thread,
            received,
            direction,
            subject,
            extract_text(obj(reply.document.get("payload", {}))),
        )


def next_page(body: dict[str, object]) -> str | None:
    return string(body["nextPageToken"]) if "nextPageToken" in body else None


def quota(reply: Reply) -> bool:
    if reply.status in {429, 500, 502, 503, 504}:
        return True
    if reply.status != 403:
        return False
    error = reply.document.get("error")
    if not isinstance(error, dict) or not isinstance(error.get("errors"), list):
        return False
    return any(
        isinstance(row, dict)
        and row.get("reason")
        in ("rateLimitExceeded", "userRateLimitExceeded", "backendError")
        for row in error["errors"]
    )


class RateBoundReads:
    def __init__(
        self,
        get: Callable[[str, dict[str, str]], Reply],
        *,
        clock: Callable[[], float] = monotonic,
        pause: Callable[[float], None] = sleep,
    ) -> None:
        self.get, self.clock, self.pause = get, clock, pause
        self.deadline = clock() + 110
        self.next_request = clock()

    def __call__(self, path: str, params: dict[str, str]) -> Reply:
        for backoff in (0.5, 1.0, None):
            now = self.clock()
            if max(now, self.next_request) >= self.deadline:
                break
            if now < self.next_request:
                self.pause(self.next_request - now)
            self.next_request = self.clock() + 0.125
            delay = 0.0
            try:
                reply = self.get(path, params)
                if not quota(reply):
                    return reply
                if re.fullmatch(r"[0-9]{1,10}", reply.retry_after):
                    delay = float(reply.retry_after)
            except RetryableProviderError:
                pass
            if backoff is None or delay > 8:
                break
            self.next_request = max(
                self.next_request, self.clock() + max(backoff, delay)
            )
        # Prevent the collector from multiplying this transport's retry budget.
        raise ProviderProtocolError
