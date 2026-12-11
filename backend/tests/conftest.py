import os

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client():
    url = os.getenv("CAREERSYNC_TEST_DATABASE_URL")
    if not url:
        pytest.skip("PostgreSQL integration URL not set")
    from careersync.api import create_app

    with TestClient(create_app(url)) as http:
        yield http
