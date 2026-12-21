"""Container-internal readiness probe; emits no response body or credentials."""

import os
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


def main() -> None:
    host = urlsplit(os.environ["CAREERSYNC_AUTH_ORIGIN"]).netloc
    request = Request(
        "http://127.0.0.1:8000/ready",
        headers={"Host": host, "X-Forwarded-Proto": "https"},
    )
    try:
        with urlopen(request, timeout=4) as response:
            if response.status != 200:
                raise OSError
    except OSError:
        raise SystemExit("CareerSync API is not ready") from None


if __name__ == "__main__":
    main()
