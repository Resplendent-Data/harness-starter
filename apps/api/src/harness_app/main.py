from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from urllib.parse import urlparse

from fastapi import FastAPI, Request, status
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from harness_app.config import Settings
from harness_app.database import Database, seed_admin
from harness_app.harness import AgentHarness
from harness_app.routers import auth, conversations, users


def create_app(settings: Settings | None = None) -> FastAPI:
    app_settings = settings or Settings()
    database = Database(app_settings.database_url)
    harness = AgentHarness(app_settings)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncGenerator[None]:
        database.create_schema()
        seed_admin(
            database,
            username=app_settings.demo_admin_username,
            password=app_settings.demo_admin_password,
        )
        try:
            yield
        finally:
            harness.close()
            database.engine.dispose()

    app = FastAPI(
        title="Custom AI Harness Starter",
        version="0.1.0",
        lifespan=lifespan,
    )
    app.state.settings = app_settings
    app.state.database = database
    app.state.harness = harness

    @app.middleware("http")
    async def security_headers(request: Request, call_next):  # type: ignore[no-untyped-def]
        if request.method in {"POST", "PUT", "PATCH", "DELETE"} and request.cookies.get(
            app_settings.session_cookie_name
        ):
            origin = request.headers.get("origin")
            if origin and urlparse(origin).netloc != request.headers.get("host"):
                return JSONResponse(
                    status_code=status.HTTP_403_FORBIDDEN,
                    content={"detail": "Cross-origin request rejected"},
                )
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "same-origin"
        return response

    app.include_router(auth.router)
    app.include_router(users.router)
    app.include_router(conversations.router)

    @app.get("/api/health", tags=["system"])
    def health() -> dict[str, str]:
        return {"status": "ok"}

    static_dir = app_settings.static_dir
    index_file = static_dir / "index.html"
    if index_file.exists():
        assets_dir = static_dir / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        def spa(full_path: str):  # type: ignore[no-untyped-def]
            requested_file = (static_dir / full_path).resolve()
            if requested_file.is_relative_to(static_dir.resolve()) and requested_file.is_file():
                return FileResponse(requested_file)
            return FileResponse(index_file)

    else:

        @app.get("/", include_in_schema=False)
        def api_root() -> dict[str, str]:
            return {
                "name": "Custom AI Harness Starter API",
                "docs": "/docs",
                "frontend": "Run the Vite development server with `npm run dev:web`.",
            }

    return app


app = create_app()
