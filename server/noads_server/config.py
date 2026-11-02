"""Runtime configuration, read from environment variables (see ``.env.example``)."""

from __future__ import annotations

import os
import tempfile
from dataclasses import dataclass
from pathlib import Path


def _int_env(name: str, default: int, minimum: int = 1) -> int:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw)
    except ValueError as exc:
        raise ValueError(f"{name} must be an integer, got {raw!r}") from exc
    if value < minimum:
        raise ValueError(f"{name} must be >= {minimum}, got {value}")
    return value


def _bool_env(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    #: If set, every /api request must send this value in the ``X-API-Key`` header.
    api_key: str | None = None
    #: Where in-flight and finished downloads live until the phone has fetched them.
    download_dir: Path = Path(tempfile.gettempdir()) / "noads-downloads"
    #: Refuse anything bigger than this (yt-dlp enforces it while downloading).
    max_filesize_mb: int = 500
    #: How many downloads may run at once.
    max_concurrent: int = 2
    #: Hard cap on jobs (running + finished-but-not-yet-expired) held at once.
    max_jobs: int = 50
    #: Finished/failed jobs and their files are deleted after this long.
    job_ttl_seconds: int = 30 * 60
    #: Netscape-format cookies file, needed for some logged-in-only Instagram posts.
    cookies_file: Path | None = None
    #: Skip the private-network check. Only for local development and tests.
    allow_private_hosts: bool = False
    #: Origins allowed to call the API from a browser (only needed for web builds).
    cors_origins: tuple[str, ...] = ()

    @classmethod
    def from_env(cls) -> "Settings":
        api_key = (os.environ.get("NOADS_API_KEY") or "").strip() or None
        cookies = (os.environ.get("NOADS_COOKIES_FILE") or "").strip()
        download_dir = (os.environ.get("NOADS_DOWNLOAD_DIR") or "").strip()
        origins = tuple(
            o.strip() for o in (os.environ.get("NOADS_CORS_ORIGINS") or "").split(",") if o.strip()
        )
        return cls(
            api_key=api_key,
            download_dir=Path(download_dir) if download_dir else cls.download_dir,
            max_filesize_mb=_int_env("NOADS_MAX_FILESIZE_MB", 500),
            max_concurrent=_int_env("NOADS_MAX_CONCURRENT", 2),
            max_jobs=_int_env("NOADS_MAX_JOBS", 50),
            job_ttl_seconds=_int_env("NOADS_JOB_TTL_MINUTES", 30) * 60,
            cookies_file=Path(cookies) if cookies else None,
            allow_private_hosts=_bool_env("NOADS_ALLOW_PRIVATE_HOSTS", False),
            cors_origins=origins,
        )
