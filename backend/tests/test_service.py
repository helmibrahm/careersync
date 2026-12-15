from datetime import UTC, date, datetime
from uuid import UUID
from zoneinfo import ZoneInfo

import pytest

from careersync.api import local_app
from careersync.models import Task
from careersync.service import order_tasks


def test_priority_deadline_and_stable_tie_break():
    def task(id: int, priority: str = "high", **kwargs) -> Task:
        return Task(id=UUID(int=id), priority=priority, **kwargs)

    items = [
        task(10, "normal", due_date=date(2025, 1, 1)),
        task(9),
        task(2, due_date=date(2026, 1, 1)),
        task(1, due_date=date(2026, 1, 1)),
        task(5, due_at=datetime(2026, 1, 1, 12, tzinfo=UTC)),
    ]
    assert [
        item.id.int for item in order_tasks(items, ZoneInfo("Asia/Kuala_Lumpur"))
    ] == [5, 1, 2, 9, 10]


def test_production_start_is_rejected(monkeypatch):
    monkeypatch.setenv("CAREERSYNC_ENV", "production")
    with pytest.raises(
        RuntimeError, match="runtime mode or authentication configuration"
    ):
        local_app()
