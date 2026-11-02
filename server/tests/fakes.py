"""A stand-in for yt-dlp so job/API tests need no network."""

from __future__ import annotations

import threading
from pathlib import Path

from noads_server.downloader import DownloadFailed, Result


class FakeDownloader:
    """Behaves like run_download. Set ``fail`` to raise, ``gate`` to hold it mid-download."""

    def __init__(self, fail: str | Exception | None = None, gate: threading.Event | None = None):
        self.fail = fail
        self.gate = gate
        self.calls: list[tuple[str, str]] = []

    def __call__(self, url, mode, settings, job_dir: Path, emit):
        self.calls.append((url, mode))
        job_dir.mkdir(parents=True, exist_ok=True)
        emit("meta", title="Funny cat", uploader="someone", thumbnail="https://t/x.jpg",
             extractor="TikTok", duration=12.5)
        emit("progress", fraction=0.5)
        if self.gate is not None:
            assert self.gate.wait(5), "test never released the gate"
        if self.fail:
            if isinstance(self.fail, Exception):
                raise self.fail
            raise DownloadFailed(self.fail)
        emit("processing")
        ext = "mp3" if mode == "audio" else "mp4"
        path = job_dir / f"clip.{ext}"
        path.write_bytes(b"0123456789" * 100)
        return Result(path=path, filename=f"Funny cat.{ext}", size=path.stat().st_size)
