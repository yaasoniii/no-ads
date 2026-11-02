"""Real yt-dlp + real ffmpeg against a video served from localhost.

TikTok/Instagram can't be hit from CI, but yt-dlp's generic extractor handles a plain
mp4 URL, which exercises everything on our side: format selection, progress hooks,
audio extraction, file serving, and cleanup.
"""

from __future__ import annotations

import functools
import http.server
import shutil
import subprocess
import threading
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from noads_server.config import Settings
from noads_server.downloader import DownloadFailed, run_download
from noads_server.main import create_app

from .conftest import wait_for

pytestmark = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg not installed")


@pytest.fixture(scope="module")
def video_server(tmp_path_factory):
    root = tmp_path_factory.mktemp("www")
    subprocess.run(
        [
            "ffmpeg", "-loglevel", "error", "-y",
            "-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=15",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest",
            str(root / "clip.mp4"),
        ],
        check=True,
    )
    # ~3 MB of noise, bigger than the 1 MB limit used in the size-limit test.
    subprocess.run(
        [
            "ffmpeg", "-loglevel", "error", "-y",
            "-f", "lavfi", "-i", "nullsrc=s=640x480:r=25,geq=random(1)*255:128:128",
            "-t", "3", "-c:v", "libx264", "-crf", "5", "-pix_fmt", "yuv420p",
            str(root / "big.mp4"),
        ],
        check=True,
    )
    assert (root / "big.mp4").stat().st_size > 1024 * 1024
    (root / "page.html").write_text("<html><body>not a video</body></html>")

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):  # keep test output clean
            pass

        def handle(self):
            try:
                super().handle()
            except ConnectionError:  # client hung up (e.g. yt-dlp aborting an oversize file)
                pass

    handler = functools.partial(Quiet, directory=str(root))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()


@pytest.fixture
def local_settings(tmp_path) -> Settings:
    return Settings(download_dir=tmp_path / "dl", allow_private_hosts=True)


def test_video_download_produces_playable_mp4_with_progress(video_server, local_settings, tmp_path):
    events: list[tuple] = []
    result = run_download(
        f"{video_server}/clip.mp4", "video", local_settings, tmp_path / "job",
        lambda kind, **data: events.append((kind, data)),
    )
    assert result.path.is_file() and result.size > 1000
    assert result.path.suffix == ".mp4" and result.filename.endswith(".mp4")
    with result.path.open("rb") as fh:
        assert fh.read(12)[4:8] == b"ftyp"  # a real MP4 container

    kinds = [k for k, _ in events]
    assert "meta" in kinds and "progress" in kinds
    fractions = [d["fraction"] for k, d in events if k == "progress"]
    assert fractions == sorted(fractions) and fractions[-1] == pytest.approx(1.0)

    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", str(result.path)],
        capture_output=True, text=True, check=True,
    ).stdout.split()
    assert set(probe) == {"video", "audio"}


def test_audio_mode_extracts_mp3(video_server, local_settings, tmp_path):
    events: list[str] = []
    result = run_download(
        f"{video_server}/clip.mp4", "audio", local_settings, tmp_path / "job",
        lambda kind, **data: events.append(kind),
    )
    assert result.path.suffix == ".mp3" and result.filename.endswith(".mp3")
    codecs = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,codec_type", "-of", "csv=p=0", str(result.path)],
        capture_output=True, text=True, check=True,
    ).stdout
    assert "mp3" in codecs and "video" not in codecs
    assert "processing" in events  # ffmpeg conversion was reported


def test_non_video_page_gives_friendly_error(video_server, local_settings, tmp_path):
    with pytest.raises(DownloadFailed) as exc:
        run_download(f"{video_server}/page.html", "video", local_settings, tmp_path / "job", lambda *a, **k: None)
    assert "isn't supported" in str(exc.value) or "video" in str(exc.value).lower()


def test_missing_file_gives_error_not_crash(video_server, local_settings, tmp_path):
    with pytest.raises(DownloadFailed):
        run_download(f"{video_server}/nope.mp4", "video", local_settings, tmp_path / "job", lambda *a, **k: None)


def test_size_limit_is_enforced(video_server, local_settings, tmp_path):
    limited = replace(local_settings, max_filesize_mb=1)
    job_dir = tmp_path / "job"
    with pytest.raises(DownloadFailed, match="size limit"):
        run_download(f"{video_server}/big.mp4", "video", limited, job_dir, lambda *a, **k: None)
    # ...while the small clip still goes through under the same limit.
    ok = run_download(f"{video_server}/clip.mp4", "video", limited, tmp_path / "job2", lambda *a, **k: None)
    assert ok.path.is_file()


def test_http_api_end_to_end(video_server, local_settings):
    """The same flow the phone performs: create -> poll -> fetch file -> delete."""
    with TestClient(create_app(local_settings)) as c:
        job = c.post("/api/jobs", json={"url": f"{video_server}/clip.mp4"}).json()
        done = wait_for(
            lambda: (j := c.get(f"/api/jobs/{job['id']}").json())["status"] in {"done", "error"} and j,
            timeout=60,
        )
        assert done["status"] == "done", done
        assert done["progress"] == 1.0 and done["filesize"] > 1000
        body = c.get(f"/api/jobs/{job['id']}/file")
        assert body.status_code == 200 and body.headers["content-type"] == "video/mp4"
        assert len(body.content) == done["filesize"]
        job_dir = local_settings.download_dir / job["id"]
        assert job_dir.exists()
        assert c.delete(f"/api/jobs/{job['id']}").status_code == 204
        assert not job_dir.exists()


def test_private_hosts_blocked_by_default(video_server, tmp_path):
    strict = Settings(download_dir=tmp_path / "dl")  # allow_private_hosts=False
    with TestClient(create_app(strict)) as c:
        r = c.post("/api/jobs", json={"url": f"{video_server}/clip.mp4"})
        assert r.status_code == 400 and "private" in r.json()["detail"].lower()
