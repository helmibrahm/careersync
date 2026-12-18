import logging
import os
import re
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, FastAPI, Header, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import URL, create_engine, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker
from starlette.exceptions import HTTPException
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .auth import PrivateAuth
from .auth_config import PrivateSettings, private_settings
from .config import (
    database_url,
    local_zone,
    private_database_url,
    production_database_url,
)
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
from .cv_contracts import (
    CVApplicationPage,
    CVApplicationView,
    CVCreate,
    CVLifecyclePage,
    CVLifecycleView,
    CVPatch,
    CVSubmissionHistory,
    CVSubmissionView,
    CVSubmissionWrite,
    CVVersionPage,
    CVVersionView,
)
from .cv_repository import CVStatus
from .cv_service import CVLibrary, version_view
from .gmail_api import register_gmail
from .hub_contracts import HubView, JobDescription, Preparation, RoundDraft, RoundView
from .identity_models import LOCAL_OWNER, Owner
from .repository import CRMRepository
from .service import CRM, Problem

PREFIX = "/api/v1"
REVISION = "0008_cv_versions"
LOG = logging.getLogger(__name__)
ORIGINS = frozenset(
    f"http://{host}:{port}"
    for host in ("localhost", "127.0.0.1")
    for port in (4178, 8000)
)
MAX_BODY = 32768
# A Hub document can contain large Unicode fields, including JSON-escaped
# supplementary codepoints. Keep the larger ceiling scoped to these routes.
UUID_SEGMENT = r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"
HUB_BODY_ROUTES = {
    "PUT": re.compile(
        rf"{PREFIX}/applications/{UUID_SEGMENT}/hub/(?:description|preparation|rounds/{UUID_SEGMENT})"
    ),
    "POST": re.compile(rf"{PREFIX}/applications/{UUID_SEGMENT}/hub/rounds"),
}
MAX_HUB_BODY = 512 * 1024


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
    def __init__(
        self,
        app: ASGIApp,
        private: PrivateSettings | None = None,
        *,
        bounded: bool = False,
    ) -> None:
        self.app = app
        self.private = private
        self.bounded = bounded

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        request = Request(scope, receive)
        request.state.request_id = uuid4().hex
        if self.private and request.url.scheme != "https":
            await problem(
                request, 403, "https_required", "Private workspace requires HTTPS."
            )(scope, receive, send)
            return
        if (
            request.url.path.startswith(PREFIX + "/")
            and request.method in {"POST", "PATCH", "PUT", "DELETE"}
            and request.url.path
            not in {PREFIX + "/auth/login", PREFIX + "/auth/logout"}
        ):
            origin = request.headers.get("origin")
            allowed = (
                request.headers.getlist("origin") == [self.private.origin]
                if self.private
                else origin is None or origin in ORIGINS
            )
            if not allowed or request.headers.get("sec-fetch-site") == "cross-site":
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
                route = HUB_BODY_ROUTES.get(request.method)
                budget = (
                    MAX_HUB_BODY
                    if route and route.fullmatch(request.url.path)
                    else MAX_BODY
                )
                async for chunk in request.stream():
                    if len(body) + len(chunk) > budget:
                        await problem(
                            request,
                            413,
                            "payload_too_large",
                            "Request body is too large.",
                        )(scope, receive, send)
                        return
                    body.extend(chunk)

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

        # Apache's body limit does not cover every proxied request. These
        # production endpoints do not consume a request body (including the
        # identity form), but still reject oversized streams at the API.
        elif self.bounded:
            size = 0
            async for chunk in request.stream():
                size += len(chunk)
                if size > MAX_BODY:
                    await problem(
                        request, 413, "payload_too_large", "Request body is too large."
                    )(scope, receive, send)
                    return

            async def empty_body() -> Message:
                return {"type": "http.request", "body": b"", "more_body": False}

            receive = empty_body

        async def uncached(message: Message) -> None:
            if message["type"] == "http.response.start":
                message["headers"] = [
                    (name, value)
                    for name, value in message.get("headers", [])
                    if name != b"cache-control"
                ]
                message["headers"].append((b"cache-control", b"no-store"))
                message["headers"].extend(
                    [
                        (b"referrer-policy", b"no-referrer"),
                        (b"x-content-type-options", b"nosniff"),
                        (b"x-frame-options", b"DENY"),
                    ]
                )
            await send(message)

        await self.app(scope, receive, uncached)


def stamp(response: Response, version: int, location: str | None = None) -> None:
    response.headers["ETag"] = f'"{version}"'
    if location:
        response.headers["Location"] = PREFIX + location


def create_app(
    url: URL | str,
    *,
    private: PrivateSettings | None = None,
    test_host: bool = True,
    gmail_review: bool = True,
    bounded: bool = False,
) -> FastAPI:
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

    auth = PrivateAuth(private, sessions) if private else None

    @asynccontextmanager
    async def lifecycle(_: FastAPI) -> AsyncIterator[None]:
        try:
            yield
        finally:
            engine.dispose()

    app = FastAPI(
        title="CareerSync API",
        version="1.2.0",
        openapi_url=None if private else "/openapi.json",
        lifespan=lifecycle,
        docs_url=None,
        redoc_url=None,
    )
    app.add_middleware(
        TrustedHostMiddleware,
        allowed_hosts=[private.host]
        if private
        else ["localhost", "127.0.0.1", *(["testserver"] if test_host else [])],
    )
    app.add_middleware(LocalRequests, private=private, bounded=bounded)

    def access(request: Request) -> Iterator[CRM]:
        owner = LOCAL_OWNER
        if auth:
            owner, _, _ = auth.current_session(
                request,
                touch=True,
                csrf=request.method not in {"GET", "HEAD", "OPTIONS"},
            )
        with sessions() as session:
            yield CRM(CRMRepository(session, owner), zone)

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
        if auth:
            with sessions() as session:
                if (
                    session.scalar(select(Owner.id).where(Owner.kind == "private"))
                    is None
                ):
                    raise Problem(
                        503, "owner_not_enrolled", "The private owner is not enrolled."
                    )
        return {"status": "ready"}

    router = APIRouter(prefix=PREFIX)
    Service = Annotated[CRM, Depends(access)]
    Match = Annotated[str | None, Header(alias="If-Match")]
    Limit = Annotated[int, Query(ge=1, le=100)]

    @router.post("/cv-versions", status_code=201)
    def create_cv(payload: CVCreate, response: Response, crm: Service) -> CVVersionView:
        with crm.session.begin():
            item = CVLibrary(crm).create(payload)
        stamp(response, item.version, f"/cv-versions/{item.id}")
        return item

    @router.get("/cv-versions")
    def cv_versions(
        crm: Service,
        search: Annotated[str, Query(max_length=160)] = "",
        status: CVStatus = "all",
        cursor: UUID | None = None,
        limit: Limit = 25,
    ) -> CVVersionPage:
        library = CVLibrary(crm)
        rows = library.repo.versions(status, search.strip(), cursor, limit)
        visible = rows[:limit]
        counts = library.repo.counts([row.id for row in visible])
        return CVVersionPage(
            items=[version_view(row, counts.get(row.id, 0)) for row in visible],
            next_cursor=rows[limit - 1].id if len(rows) > limit else None,
        )

    @router.get("/cv-versions/{id}")
    def get_cv(id: UUID, response: Response, crm: Service) -> CVVersionView:
        library = CVLibrary(crm)
        item = library.view(library.version(id))
        stamp(response, item.version)
        return item

    @router.patch("/cv-versions/{id}")
    def patch_cv(
        id: UUID,
        payload: CVPatch,
        response: Response,
        crm: Service,
        if_match: Match = None,
    ) -> CVVersionView:
        with crm.session.begin():
            item = CVLibrary(crm).patch(id, payload, if_match)
        stamp(response, item.version)
        return item

    @router.get("/cv-versions/{id}/activity")
    def cv_activity(id: UUID, crm: Service) -> CVLifecyclePage:
        library = CVLibrary(crm)
        library.version(id)
        return CVLifecyclePage(
            items=[
                CVLifecycleView.model_validate(row)
                for row in library.repo.lifecycle(id)
            ]
        )

    @router.get("/cv-versions/{id}/applications")
    def cv_applications(
        id: UUID, crm: Service, cursor: UUID | None = None, limit: Limit = 25
    ) -> CVApplicationPage:
        library = CVLibrary(crm)
        library.version(id)
        rows = library.repo.associated(id, cursor, limit)
        return CVApplicationPage(
            items=[
                CVApplicationView(
                    id=row.id,
                    role=row.role_title,
                    company=row.company.name,
                    archived=row.archived,
                )
                for row in rows[:limit]
            ],
            next_cursor=rows[limit - 1].id if len(rows) > limit else None,
        )

    @router.get("/applications/{id}/cv-submissions")
    def cv_history(id: UUID, response: Response, crm: Service) -> CVSubmissionHistory:
        item = CVLibrary(crm).history(id)
        stamp(response, item.version)
        return item

    @router.post("/applications/{id}/cv-submissions", status_code=201)
    def record_cv(
        id: UUID,
        payload: CVSubmissionWrite,
        response: Response,
        crm: Service,
        if_match: Match = None,
    ) -> CVSubmissionView:
        with crm.session.begin():
            app_record = crm.application(id, lock=True)
            item = CVLibrary(crm).record(
                app_record, payload, if_match, corrects_id=payload.corrects_id
            )
        stamp(response, app_record.version)
        return item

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
            record = crm.create_application(payload)
            if payload.initial_cv:
                CVLibrary(crm).record(record, payload.initial_cv, initial=True)
            item = crm.view(record)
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

    @router.get("/applications/{id}/hub")
    def hub(id: UUID, response: Response, crm: Service) -> HubView:
        view = crm.read_hub(id)
        stamp(response, view.version)
        return view

    @router.put("/applications/{id}/hub/description")
    def save_description(
        id: UUID,
        payload: JobDescription,
        response: Response,
        crm: Service,
        if_match: Match = None,
    ) -> HubView:
        with crm.session.begin():
            view = crm.save_description(id, payload, if_match)
        stamp(response, view.version)
        return view

    @router.delete("/applications/{id}/hub/description")
    def delete_description(
        id: UUID, response: Response, crm: Service, if_match: Match = None
    ) -> HubView:
        with crm.session.begin():
            view = crm.save_description(id, None, if_match)
        stamp(response, view.version)
        return view

    @router.put("/applications/{id}/hub/preparation")
    def save_preparation(
        id: UUID,
        payload: Preparation,
        response: Response,
        crm: Service,
        if_match: Match = None,
    ) -> HubView:
        with crm.session.begin():
            view = crm.save_preparation(id, payload, if_match)
        stamp(response, view.version)
        return view

    @router.post("/applications/{id}/hub/rounds", status_code=201)
    def add_round(
        id: UUID, payload: RoundDraft, response: Response, crm: Service
    ) -> RoundView:
        with crm.session.begin():
            view = crm.save_round(id, payload)
        stamp(response, view.version, f"/applications/{id}/hub/rounds/{view.id}")
        return view

    @router.put("/applications/{id}/hub/rounds/{task_id}")
    def edit_round(
        id: UUID,
        task_id: UUID,
        payload: RoundDraft,
        response: Response,
        crm: Service,
        if_match: Match = None,
    ) -> RoundView:
        with crm.session.begin():
            view = crm.save_round(id, payload, task_id, if_match)
        stamp(response, view.version)
        return view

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

    if gmail_review:
        register_gmail(router, access, fixture_sync=private is None)
    app.include_router(router)
    if auth:
        app.include_router(auth.router())
    return app


def production_app() -> FastAPI:
    if os.getenv("CAREERSYNC_ENV") != "private":
        raise RuntimeError("CareerSync production requires private mode")
    url = production_database_url()
    if url.username != "careersync_app":
        raise RuntimeError("CareerSync production requires the runtime database role")
    if any(
        not os.getenv(name + "_FILE")
        for name in ("CAREERSYNC_AUTH_KEY", "CAREERSYNC_GOOGLE_CLIENT_SECRET")
    ):
        raise RuntimeError("CareerSync production requires authentication secret files")
    return create_app(
        url,
        private=private_settings(),
        test_host=False,
        gmail_review=False,
        bounded=True,
    )


def local_app() -> FastAPI:
    mode = os.environ.get("CAREERSYNC_ENV")
    if mode == "private":
        settings = private_settings()
        return create_app(private_database_url(), private=settings, test_host=False)
    if mode != "local-development" or any(
        key.startswith(("CAREERSYNC_AUTH_", "CAREERSYNC_GOOGLE_")) for key in os.environ
    ):
        raise RuntimeError(
            "Invalid CareerSync runtime mode or authentication configuration"
        )
    return create_app(database_url(), test_host=False)
