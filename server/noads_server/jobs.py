"""In-memory job tracking. One job = one link being downloaded for one client."""

from __future__ import annotations

import secrets
import shutil
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Optional

from .config import Settings
from .downloader import DownloadFailed, Mode, Result, run_download

# download_fn(url, mode, settings, job_dir, emit) -> Result
DownloadFn = Callable[..., Result]

QUEUED = "queued"
EXTRACTING = "extracting"
DOWNLOADING = "downloading"
PROCESSING = "processing"
DONE = "done"
ERROR = "error"
_FINISHED = {DONE, ERROR}


class TooManyJobs(Exception):
    """Raised when the server is holding as many jobs as it is willing to."""


@dataclass
class Job:
    id: str
    url: str
    mode: Mode
    directory: Path
    created_at: float = field(default_factory=time.time)
    finished_at: Optional[float] = None
    status: str = QUEUED
    progress: float = 0.0
    title: Optional[str] = None
    uploader: Optional[str] = None
    thumbnail: Optional[str] = None
    extractor: Optional[str] = None
    duration: Optional[float] = None
    filename: Optional[str] = None
    filesize: Optional[int] = None
    error: Optional[str] = None
    path: Optional[Path] = None

    def public(self) -> dict[str, Any]:
        """The fields a client may see (never filesystem paths)."""
        return {
            "id": self.id,
            "status": self.status,
            "progress": round(self.progress, 4),
            "mode": self.mode,
            "title": self.title,
            "uploader": self.uploader,
            "thumbnail": self.thumbnail,
            "extractor": self.extractor,
            "duration": self.duration,
            "filename": self.filename,
            "filesize": self.filesize,
            "error": self.error,
        }


class JobManager:
    def __init__(self, settings: Settings, download_fn: DownloadFn = run_download) -> None:
        self._settings = settings
        self._download_fn = download_fn
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()
        self._pool = ThreadPoolExecutor(
            max_workers=settings.max_concurrent, thread_name_prefix="noads-dl"
        )
        settings.download_dir.mkdir(parents=True, exist_ok=True)

    # -- public API ---------------------------------------------------------------

    def create(self, url: str, mode: Mode) -> Job:
        self.cleanup()
        with self._lock:
            if len(self._jobs) >= self._settings.max_jobs:
                raise TooManyJobs("The server is busy. Try again in a minute.")
            job_id = secrets.token_hex(12)
            job = Job(id=job_id, url=url, mode=mode, directory=self._settings.download_dir / job_id)
            self._jobs[job_id] = job
        self._pool.submit(self._run, job)
        return job

    def get(self, job_id: str) -> Optional[Job]:
        with self._lock:
            return self._jobs.get(job_id)

    def delete(self, job_id: str) -> bool:
        with self._lock:
            job = self._jobs.pop(job_id, None)
        if job is None:
            return False
        shutil.rmtree(job.directory, ignore_errors=True)
        return True

    def cleanup(self) -> int:
        """Drop finished jobs older than the TTL, and stuck jobs older than twice it."""
        now = time.time()
        ttl = self._settings.job_ttl_seconds
        expired: list[Job] = []
        with self._lock:
            for job in list(self._jobs.values()):
                finished_old = job.finished_at is not None and now - job.finished_at > ttl
                stuck = job.finished_at is None and now - job.created_at > ttl * 2
                if finished_old or stuck:
                    expired.append(self._jobs.pop(job.id))
        for job in expired:
            shutil.rmtree(job.directory, ignore_errors=True)
        return len(expired)

    def shutdown(self) -> None:
        self._pool.shutdown(wait=False, cancel_futures=True)

    # -- worker -------------------------------------------------------------------

    def _emit(self, job: Job, kind: str, **data: Any) -> None:
        with self._lock:
            if kind == "meta":
                job.title = data.get("title") or job.title
                job.uploader = data.get("uploader") or job.uploader
                job.thumbnail = data.get("thumbnail") or job.thumbnail
                job.extractor = data.get("extractor") or job.extractor
                job.duration = data.get("duration") or job.duration
                if job.status in {QUEUED, EXTRACTING}:
                    job.status = DOWNLOADING
            elif kind == "progress":
                job.status = DOWNLOADING if job.status != PROCESSING else job.status
                # Leave headroom: the last bit is merging/converting, not downloading.
                job.progress = max(job.progress, min(0.99, float(data["fraction"])))
            elif kind == "processing":
                job.status = PROCESSING

    def _run(self, job: Job) -> None:
        with self._lock:
            job.status = EXTRACTING
        try:
            result = self._download_fn(
                job.url,
                job.mode,
                self._settings,
                job.directory,
                lambda kind, **data: self._emit(job, kind, **data),
            )
        except DownloadFailed as exc:
            self._finish(job, error=str(exc))
        except Exception:  # never leak internals to the client
            self._finish(job, error="Something went wrong while downloading.")
        else:
            self._finish(job, result=result)

    def _finish(self, job: Job, *, result: Optional[Result] = None, error: Optional[str] = None) -> None:
        with self._lock:
            job.finished_at = time.time()
            if result is not None:
                job.status = DONE
                job.progress = 1.0
                job.path = result.path
                job.filename = result.filename
                job.filesize = result.size
            else:
                job.status = ERROR
                job.error = error or "The download failed."
        if result is None:
            shutil.rmtree(job.directory, ignore_errors=True)
