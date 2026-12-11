import logging
import os
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, FastAPI, Header, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import URL, create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker
from starlette.exceptions import HTTPException
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .config import database_url, local_zone
from .contracts import (
    ApplicationCreate,
    ApplicationPage,
    ApplicationPatch,
    ApplicationView,
    CompanyCreate,
    CompanyView,
    HistoryPage,
    TaskCreate,
    TaskPatch,
    TaskView,
    TodayView,
)
from .repository import CRMRepository
from .service import CRM, Problem

PREFIX = "/api/v1"
REVISION = "0001_crm"
LOG = logging.getLogger(__name__)
ORIGINS = frozenset(
    f"http://{host}:{port}"
    for host in ("localhost", "127.0.0.1")
    for port in (4178, 8000)
)
MAX_BODY = 32768


def problem(
    request: Request,
    status: int,
    code: str,
    message: str,
    fields: list[dict[str, str]] | None = None,
) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={
            "error": {
                "code": code,
                "message": message,
                "fields": fields or [],
                "request_id": request.state.request_id,
            }
        },
        headers={"Cache-Control": "no-store"},
    )


class LocalRequests:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        request = Request(scope, receive)
        request.state.request_id = uuid4().hex
        if request.url.path.startswith(PREFIX) and request.method in {"POST", "PATCH"}:
            origin = request.headers.get("origin")
            if (origin is not None and origin not in ORIGINS) or request.headers.get(
                "sec-fetch-site"
            ) == "cross-site":
                response = problem(
                    request, 403, "forbidden", "Only the local workspace is allowed."
                )
            elif (
                request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
                != "application/json"
            ):
                response = problem(
                    request, 415, "unsupported_content_type", "Use application/json."
                )
            else:
                body = bytearray()
                async for chunk in request.stream():
                    body.extend(chunk)
                    if len(body) > MAX_BODY:
                        await problem(
                            request,
                            413,
                            "payload_too_large",
                            "Request body is too large.",
                        )(scope, receive, send)
                        return

                async def replay() -> Message:
                    return {
                        "type": "http.request",
                        "body": bytes(body),
                        "more_body": False,
                    }

                receive = replay
                response = None
            if response is not None:
                await response(scope, receive, send)
                return

        async def uncached(message: Message) -> None:
            if message["type"] == "http.response.start":
                message.setdefault("headers", []).append(
                    (b"cache-control", b"no-store")
                )
            await send(message)

        await self.app(scope, receive, uncached)


def stamp(response: Response, version: int, location: str | None = None) -> None:
    response.headers["ETag"] = f'"{version}"'
    if location:
        response.headers["Location"] = PREFIX + location


def create_app(url: URL | str) -> FastAPI:
    zone = local_zone()
    engine = create_engine(
        url,
        pool_pre_ping=True,
        pool_size=4,
        max_overflow=2,
        pool_timeout=4,
        connect_args={"connect_timeout": 3, "options": "-c timezone=UTC"},
        hide_parameters=True,
    )
    sessions = sessionmaker(engine, expire_on_commit=False)

    @asynccontextmanager
    async def lifecycle(_: FastAPI) -> AsyncIterator[None]:
        try:
            yield
        finally:
            engine.dispose()

    app = FastAPI(
        title="CareerSync Local Development API",
        version="1.1.0",
        lifespan=lifecycle,
        docs_url=None,
        redoc_url=None,
    )
    app.add_middleware(
        TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"]
    )
    app.add_middleware(LocalRequests)

    def access() -> Iterator[CRM]:
        with sessions() as session:
            yield CRM(CRMRepository(session), zone)

    @app.exception_handler(Problem)
    async def domain_error(request: Request, exc: Problem) -> JSONResponse:
        return problem(request, exc.status, exc.code, exc.message)

    @app.exception_handler(RequestValidationError)
    async def validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        fields = [
            {
                "path": ".".join(str(part) for part in item["loc"][:-1])
                if item["type"] == "extra_forbidden"
                else ".".join(map(str, item["loc"])),
                "code": item["type"],
            }
            for item in exc.errors()
        ]
        return problem(
            request, 422, "invalid_field", "Check the request fields.", fields
        )

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException) -> JSONResponse:
        return problem(
            request, exc.status_code, "http_error", "Request could not be processed."
        )

    @app.exception_handler(SQLAlchemyError)
    async def database_error(request: Request, _: SQLAlchemyError) -> JSONResponse:
        LOG.warning("database_operation_failed request_id=%s", request.state.request_id)
        return problem(
            request,
            503,
            "temporarily_unavailable",
            "The database is temporarily unavailable.",
        )

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/ready")
    def ready() -> dict[str, str]:
        with engine.connect() as conn:
            current = conn.execute(
                text("SELECT version_num FROM alembic_version")
            ).scalar_one_or_none()
        if current != REVISION:
            raise Problem(503, "migration_required", "Run the database migrations.")
        return {"status": "ready"}

    router = APIRouter(prefix=PREFIX)
    Service = Annotated[CRM, Depends(access)]
    Match = Annotated[str | None, Header(alias="If-Match")]
    Limit = Annotated[int, Query(ge=1, le=100)]

    @router.post("/companies", status_code=201)
    def create_company(
        payload: CompanyCreate, response: Response, crm: Service
    ) -> CompanyView:
        with crm.session.begin():
            item = CompanyView.model_validate(crm.create_company(payload.name))
        response.headers["Location"] = f"{PREFIX}/companies/{item.id}"
        return item

    @router.get("/companies/{company_id}")
    def get_company(company_id: UUID, crm: Service) -> CompanyView:
        return CompanyView.model_validate(crm.company(company_id))

    @router.post("/applications", status_code=201)
    def create_application(
        payload: ApplicationCreate, response: Response, crm: Service
    ) -> ApplicationView:
        with crm.session.begin():
            item = crm.view(crm.create_application(payload))
        stamp(response, item.version, f"/applications/{item.id}")
        return item

    @router.get("/applications")
    def applications(
        crm: Service, cursor: UUID | None = None, limit: Limit = 25
    ) -> ApplicationPage:
        rows = crm.repo.applications(cursor, limit)
        return ApplicationPage(
            items=[crm.view(row) for row in rows[:limit]],
            next_cursor=rows[limit - 1].id if len(rows) > limit else None,
        )

    @router.get("/applications/{id}")
    def application(id: UUID, response: Response, crm: Service) -> ApplicationView:
        item = crm.view(crm.application(id))
        stamp(response, item.version)
        return item

    @router.patch("/applications/{id}")
    def patch_application(
        id: UUID,
        payload: ApplicationPatch,
        response: Response,
        crm: Service,
        if_match: Match = None,
    ) -> ApplicationView:
        with crm.session.begin():
            item = crm.view(crm.patch_application(id, payload, if_match))
        stamp(response, item.version)
        return item

    @router.post("/applications/{id}/tasks", status_code=201)
    def create_task(
        id: UUID, payload: TaskCreate, response: Response, crm: Service
    ) -> TaskView:
        with crm.session.begin():
            item = TaskView.model_validate(
                crm.add_task(crm.application(id, lock=True), payload)
            )
        stamp(response, item.version, f"/applications/{id}/tasks/{item.id}")
        return item

    @router.get("/applications/{id}/tasks/{task_id}")
    def task(id: UUID, task_id: UUID, response: Response, crm: Service) -> TaskView:
        item = TaskView.model_validate(crm.task(id, task_id))
        stamp(response, item.version)
        return item

    @router.patch("/applications/{id}/tasks/{task_id}")
    def patch_task(
        id: UUID,
        task_id: UUID,
        payload: TaskPatch,
        response: Response,
        crm: Service,
        if_match: Match = None,
    ) -> TaskView:
        with crm.session.begin():
            item = TaskView.model_validate(
                crm.patch_task(id, task_id, payload, if_match)
            )
        stamp(response, item.version)
        return item

    @router.get("/applications/{id}/next-action")
    def next_action(id: UUID, crm: Service) -> TaskView | None:
        return crm.next_action(crm.application(id))

    @router.get("/applications/{id}/history")
    def history(
        id: UUID, crm: Service, cursor: UUID | None = None, limit: Limit = 25
    ) -> HistoryPage:
        items, next_cursor = crm.history(id, cursor, limit)
        return HistoryPage(items=items, next_cursor=next_cursor)

    @router.get("/today")
    def today(crm: Service) -> TodayView:
        return crm.today()

    app.include_router(router)
    return app


def local_app() -> FastAPI:
    if os.environ.get("CAREERSYNC_ENV") != "local-development":
        raise RuntimeError("CareerSync has no authenticated production mode")
    return create_app(database_url())
