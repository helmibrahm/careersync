import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit

CALLBACK_PATH = "/api/v1/auth/callback"


@dataclass(frozen=True)
class PrivateSettings:
    origin: str
    host: str
    client_id: str
    client_secret: str = field(repr=False)
    key: bytes = field(repr=False)

    @property
    def redirect_uri(self) -> str:
        return self.origin + CALLBACK_PATH


def secret(name: str) -> str:
    value, file = os.getenv(name), os.getenv(name + "_FILE")
    if value is not None and file is not None:
        raise ValueError
    if file is not None:
        with Path(file).open(encoding="ascii") as source:
            value = source.read(1025).strip()
    if not value or len(value) > 1024 or not value.isascii():
        raise ValueError
    return value


def private_settings() -> PrivateSettings:
    try:
        origin = os.getenv("CAREERSYNC_AUTH_ORIGIN", "")
        parsed = urlsplit(origin)
        host = parsed.hostname
        port = parsed.port
        if (
            not host
            or len(host) > 253
            or not re.fullmatch(r"[a-z0-9]+(?:[a-z0-9.-]*[a-z0-9])?", host)
            or ".." in host
            or port == 0
            or origin != f"https://{host}" + (f":{port}" if port is not None else "")
            or port == 443  # Browser Origin omits the default port.
        ):
            raise ValueError
        client_id = os.getenv("CAREERSYNC_GOOGLE_CLIENT_ID", "")
        if not re.fullmatch(
            r"[A-Za-z0-9_-]{1,200}\.apps\.googleusercontent\.com", client_id
        ):
            raise ValueError
        client_secret = secret("CAREERSYNC_GOOGLE_CLIENT_SECRET")
        raw_key = secret("CAREERSYNC_AUTH_KEY")
        if not re.fullmatch(r"[a-fA-F0-9]{64}", raw_key) or not re.fullmatch(
            r"[!-~]{16,512}", client_secret
        ):
            raise ValueError
        key = bytes.fromhex(raw_key)
        if len(set(key)) < 2:
            raise ValueError
    except ValueError, OSError:
        raise RuntimeError(
            "Invalid or missing CareerSync authentication configuration"
        ) from None
    return PrivateSettings(origin, host, client_id, client_secret, key)
