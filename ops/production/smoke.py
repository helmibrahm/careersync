"""Read-only HTTPS smoke, apart from a cross-origin write that must be rejected."""

import argparse
import http.client
import ssl
from urllib.parse import urlsplit


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin", help="Canonical HTTPS origin; no trailing slash")
    parser.add_argument("--ca-file", help="Optional private CA in PEM format")
    args = parser.parse_args()
    url = urlsplit(args.origin)
    if (
        url.scheme != "https"
        or not url.hostname
        or args.origin != f"https://{url.netloc}"
        or url.username
    ):
        parser.error("provide an HTTPS origin without credentials, path or query")
    context = ssl.create_default_context(cafile=args.ca_file)

    def probe(method, path, expected, *, headers=None, body=None, check=None):
        conn = http.client.HTTPSConnection(
            url.hostname, url.port, context=context, timeout=10
        )
        try:
            conn.request(method, path, body=body, headers=headers or {})
            response = conn.getresponse()
            data = response.read(131072)
            if response.status != expected or (
                check is not None and not check(response, data)
            ):
                raise SystemExit(
                    f"Unexpected HTTPS result for {method} {path}: {response.status}"
                )
            print(f"{method} {path}: {response.status}")
        finally:
            conn.close()

    probe(
        "GET",
        "/?mode=local",
        200,
        check=lambda r, data: (
            b'id="root"' in data and r.getheader("Cache-Control") == "no-store"
        ),
    )
    probe("GET", "/api/v1/session", 401)
    probe(
        "GET",
        "/api/v1/applications",
        401,
        headers={"Forwarded": "proto=http", "X-Forwarded-Proto": "http"},
    )
    probe("GET", "/api/v1/cv-versions", 401)
    probe("GET", "/api/v1/gmail/review", 404)
    probe(
        "POST",
        "/api/v1/applications",
        403,
        body="{}",
        headers={
            "Origin": "https://foreign.example.invalid",
            "Content-Type": "application/json",
        },
    )
    probe("GET", "/ready", 404)


if __name__ == "__main__":
    main()
