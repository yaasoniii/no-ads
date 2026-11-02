"""FastAPI app: the HTTP surface the mobile app talks to."""

from __future__ import annotations

import asyncio
import mimetypes
import secrets
from contextlib import asynccontextmanager
from typing import Literal, Optional

import yt_dlp
from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field

from . import __version__
from .config import Settings
from .downloader import run_download
from .jobs import DONE, ERROR, DownloadFn, JobManager, TooManyJobs
from .security import UnsafeURLError, validate_public_url


class CreateJob(BaseModel):
    url: str = Field(..., description="Link to a video (TikTok, Instagram, and many more).")
    mode: Literal["video", "audio"] = "video"


class JobStatus(BaseModel):
    id: str
    status: Literal["queued", "extracting", "downloading", "processing", "done", "error"]
    progress: float
    mode: Literal["video", "audio"]
    title: Optional[str] = None
    uploader: Optional[str] = None
    thumbnail: Optional[str] = None
    extractor: Optional[str] = None
    duration: Optional[float] = None
    filename: Optional[str] = None
    filesize: Optional[int] = None
    error: Optional[str] = None


def create_app(
    settings: Optional[Settings] = None, download_fn: DownloadFn = run_download
) -> FastAPI:
    settings = settings or Settings.from_env()
    manager = JobManager(settings, download_fn)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        async def sweep() -> None:
            while True:
                await asyncio.sleep(60)
                manager.cleanup()

        task = asyncio.create_task(sweep())
        try:
            yield
        finally:
            task.cancel()
            manager.shutdown()

    app = FastAPI(title="no-ads server", version=__version__, lifespan=lifespan)

    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=list(settings.cors_origins),
            allow_methods=["GET", "POST", "DELETE"],
            allow_headers=["X-API-Key", "Content-Type"],
        )

    def require_key(x_api_key: Optional[str] = Header(default=None)) -> None:
        if settings.api_key is None:
            return
        if not x_api_key or not secrets.compare_digest(
            x_api_key.encode(), settings.api_key.encode()
        ):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or missing API key.")

    def get_job(job_id: str):
        job = manager.get(job_id)
        if job is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Download not found (it may have expired).")
        return job

    @app.get("/health")
    def health() -> dict:
        # Deliberately unauthenticated so the app can tell "server up" from "wrong key".
        return {
            "status": "ok",
            "version": __version__,
            "yt_dlp": yt_dlp.version.__version__,
            "auth_required": settings.api_key is not None,
        }

    @app.post(
        "/api/jobs",
        response_model=JobStatus,
        status_code=status.HTTP_202_ACCEPTED,
        dependencies=[Depends(require_key)],
    )
    def create_job(body: CreateJob) -> dict:
        try:
            url = validate_public_url(body.url, allow_private=settings.allow_private_hosts)
        except UnsafeURLError as exc:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
        try:
            job = manager.create(url, body.mode)
        except TooManyJobs as exc:
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, str(exc)) from exc
        return job.public()

    @app.get("/api/jobs/{job_id}", response_model=JobStatus, dependencies=[Depends(require_key)])
    def job_status(job_id: str) -> dict:
        return get_job(job_id).public()

    @app.get("/api/jobs/{job_id}/file", dependencies=[Depends(require_key)])
    def job_file(job_id: str) -> FileResponse:
        job = get_job(job_id)
        if job.status == ERROR:
            raise HTTPException(status.HTTP_410_GONE, job.error or "The download failed.")
        if job.status != DONE or job.path is None or not job.path.is_file():
            raise HTTPException(status.HTTP_409_CONFLICT, "The download isn't finished yet.")
        media_type = mimetypes.guess_type(job.path.name)[0] or "application/octet-stream"
        return FileResponse(job.path, media_type=media_type, filename=job.filename)

    @app.delete(
        "/api/jobs/{job_id}",
        status_code=status.HTTP_204_NO_CONTENT,
        dependencies=[Depends(require_key)],
    )
    def delete_job(job_id: str) -> Response:
        manager.delete(job_id)  # idempotent on purpose
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    return app


# Run with:  uvicorn noads_server.main:create_app --factory
# (the app is built from environment variables; see .env.example)
