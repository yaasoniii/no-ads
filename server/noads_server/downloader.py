"""The yt-dlp wrapper: turns (url, mode) into one finished file on disk."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Literal

import yt_dlp
from yt_dlp.utils import DownloadError as YtDlpDownloadError

from .config import Settings

Mode = Literal["video", "audio"]

#: ``kind`` is one of "meta", "progress", "processing". Payload depends on kind.
EventCallback = Callable[..., None]

# Prefer H.264 video + AAC audio in an mp4: it plays everywhere and the phone's gallery
# accepts it without re-encoding. Fall back to whatever is best if that isn't offered.
_H264 = r"[vcodec~='^(avc1|h264)']"
VIDEO_FORMAT = (
    f"bv*{_H264}+ba[ext=m4a]"
    f"/bv*{_H264}+ba"
    f"/b{_H264}"
    "/b[ext=mp4]"
    "/bv*+ba"
    "/b"
)
AUDIO_FORMAT = "ba[ext=m4a]/ba/b"

_MEDIA_EXTENSIONS = {".mp4", ".mkv", ".webm", ".mov", ".m4v", ".mp3", ".m4a", ".aac", ".opus", ".ogg"}
_ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")


class DownloadFailed(Exception):
    """A download failed for a reason worth telling the user. The message is user-facing."""


@dataclass(frozen=True)
class Result:
    path: Path
    #: Name to suggest to the client, e.g. ``My clip.mp4``.
    filename: str
    size: int


class _RecordingLogger:
    """Keeps yt-dlp quiet but remembers the lines that explain an empty result.

    Some failures (e.g. a file over the size limit) are *skipped* by yt-dlp with only a
    log line rather than raised. yt-dlp routes those lines through different log levels
    depending on context, so watch all of them.
    """

    def __init__(self) -> None:
        self.size_limit_message: str | None = None
        self.last_error: str | None = None

    def _seen(self, msg: str) -> None:
        if "max-filesize" in str(msg).lower():
            self.size_limit_message = str(msg)

    def debug(self, msg: str) -> None:
        self._seen(msg)

    def info(self, msg: str) -> None:
        self._seen(msg)

    def warning(self, msg: str) -> None:
        self._seen(msg)

    def error(self, msg: str) -> None:
        self._seen(msg)
        self.last_error = str(msg)


def safe_filename(title: str | None, ext: str, fallback: str = "video") -> str:
    """Make a filename that is safe on every OS and in an HTTP header."""
    text = unicodedata.normalize("NFKC", title or "")
    # Whitespace controls (tab, newline) become spaces *before* non-printables are
    # dropped, otherwise "a\tb" would collapse into "ab".
    text = re.sub(r"\s", " ", text)
    text = "".join(ch for ch in text if ch.isprintable())
    text = re.sub(r'[\\/:*?"<>|]', " ", text)
    text = re.sub(r"\s+", " ", text).strip(" .")
    text = text[:80].rstrip(" .") or fallback
    ext = re.sub(r"[^A-Za-z0-9]", "", ext) or "bin"
    return f"{text}.{ext}"


def friendly_error(message: str) -> str:
    """Turn a raw yt-dlp error into something a person can act on."""
    clean = _ANSI.sub("", message or "").strip()
    clean = re.sub(r"^ERROR:\s*", "", clean)
    clean = re.sub(r"^\[[^\]]+\]\s*[\w-]+:\s*", "", clean)  # "[TikTok] 123: " prefix
    clean = re.sub(r"\s*\(caused by .*\)\s*$", "", clean)  # yt-dlp's internal exception tail
    lowered = clean.lower()

    if "unsupported url" in lowered:
        return "That link isn't supported, or it doesn't point to a video."
    if any(s in lowered for s in ("login required", "log in", "sign in", "cookies", "private")):
        return (
            "This post needs a logged-in session (or is private). "
            "Add a cookies file on the server — see the README."
        )
    if any(s in lowered for s in ("429", "rate-limit", "rate limit", "too many requests")):
        return "The site is rate-limiting the server. Try again in a few minutes."
    if "ip address is blocked" in lowered or ("blocked" in lowered and "ip" in lowered):
        return (
            "The site is blocking this server's IP address. "
            "Hosting at home (residential IP) usually works better than a cloud server."
        )
    if "larger than max-filesize" in lowered or "max-filesize" in lowered:
        return "That video is larger than the server's size limit."
    if "http error 404" in lowered:
        return "That link doesn't exist anymore (404). Check it and try again."
    if "http error 403" in lowered:
        return "The site refused the request (403). It may be private or blocking this server."
    if "video unavailable" in lowered or "not available" in lowered or "has been removed" in lowered:
        return "That video is unavailable (removed, region-locked, or private)."
    if "ffmpeg" in lowered and ("not found" in lowered or "not installed" in lowered):
        return "The server is missing ffmpeg."
    return clean[:300] or "The download failed."


def build_options(
    settings: Settings,
    job_dir: Path,
    mode: Mode,
    progress_hook: Callable[[dict[str, Any]], None],
    postprocessor_hook: Callable[[dict[str, Any]], None],
    logger: Any = None,
) -> dict[str, Any]:
    opts: dict[str, Any] = {
        "logger": logger or _RecordingLogger(),
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "outtmpl": {"default": str(job_dir / "%(id).60B.%(ext)s")},
        "restrictfilenames": True,
        "overwrites": True,
        # One item only: a profile/playlist link yields its first video, a carousel
        # its first slide. Never let a stray link queue hundreds of downloads.
        "noplaylist": True,
        "playlist_items": "1",
        "max_filesize": settings.max_filesize_mb * 1024 * 1024,
        "socket_timeout": 20,
        "retries": 3,
        "fragment_retries": 3,
        "concurrent_fragment_downloads": 4,
        "progress_hooks": [progress_hook],
        "postprocessor_hooks": [postprocessor_hook],
    }
    if settings.cookies_file:
        opts["cookiefile"] = str(settings.cookies_file)

    if mode == "audio":
        opts["format"] = AUDIO_FORMAT
        opts["postprocessors"] = [
            {"key": "FFmpegExtractAudio", "preferredcodec": "mp3", "preferredquality": "192"}
        ]
    else:
        opts["format"] = VIDEO_FORMAT
        opts["merge_output_format"] = "mp4"
    return opts


def _first_entry(info: dict[str, Any]) -> dict[str, Any]:
    if info.get("_type") == "playlist":
        for entry in info.get("entries") or []:
            if entry:
                return entry
        raise DownloadFailed("No downloadable video found at that link.")
    return info


def _find_output(info: dict[str, Any], job_dir: Path) -> Path:
    for item in info.get("requested_downloads") or []:
        candidate = item.get("filepath")
        if candidate and Path(candidate).is_file():
            return Path(candidate)
    # Fallback: the biggest media file in the job directory.
    files = [p for p in job_dir.iterdir() if p.is_file() and p.suffix.lower() in _MEDIA_EXTENSIONS]
    if not files:
        raise DownloadFailed("The download finished but no file was produced.")
    return max(files, key=lambda p: p.stat().st_size)


def run_download(
    url: str,
    mode: Mode,
    settings: Settings,
    job_dir: Path,
    emit: EventCallback,
) -> Result:
    """Download ``url`` into ``job_dir`` and return the finished file.

    ``emit`` is called from this (worker) thread with:
      * ``emit("meta", title=..., uploader=..., thumbnail=..., extractor=..., duration=...)``
      * ``emit("progress", fraction=0..1)``
      * ``emit("processing")`` when merging/converting after the bytes are in
    """
    job_dir.mkdir(parents=True, exist_ok=True)
    seen_meta = False
    # yt-dlp reports progress per stream (video, then audio), so track each one and
    # report the overall fraction instead of a bar that resets to zero.
    streams: dict[str, tuple[float, float]] = {}

    def progress_hook(d: dict[str, Any]) -> None:
        nonlocal seen_meta
        info = d.get("info_dict") or {}
        if not seen_meta and info:
            seen_meta = True
            emit(
                "meta",
                title=info.get("title"),
                uploader=info.get("uploader") or info.get("channel"),
                thumbnail=info.get("thumbnail"),
                extractor=info.get("extractor_key") or info.get("extractor"),
                duration=info.get("duration"),
            )
        status = d.get("status")
        key = str(d.get("filename") or d.get("tmpfilename") or "stream")
        if status == "downloading":
            done = float(d.get("downloaded_bytes") or 0)
            total = float(d.get("total_bytes") or d.get("total_bytes_estimate") or 0)
            streams[key] = (done, total)
        elif status == "finished":
            _, total = streams.get(key, (0.0, 0.0))
            size = float(d.get("total_bytes") or d.get("downloaded_bytes") or total)
            streams[key] = (size, size)
        else:
            return
        total_all = sum(t for _, t in streams.values())
        if total_all > 0:
            fraction = sum(min(d_, t) for d_, t in streams.values()) / total_all
            emit("progress", fraction=max(0.0, min(1.0, fraction)))

    def postprocessor_hook(d: dict[str, Any]) -> None:
        if d.get("status") == "started":
            emit("processing")

    log = _RecordingLogger()
    options = build_options(settings, job_dir, mode, progress_hook, postprocessor_hook, log)

    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info(url, download=True)
    except YtDlpDownloadError as exc:
        raise DownloadFailed(friendly_error(str(exc))) from exc
    except DownloadFailed:
        raise
    except Exception as exc:  # yt-dlp can raise assorted errors (network, parsing, ...)
        raise DownloadFailed(friendly_error(str(exc))) from exc

    if not info:
        raise DownloadFailed("No downloadable video found at that link.")
    entry = _first_entry(info)
    try:
        path = _find_output(entry, job_dir)
    except DownloadFailed:
        # yt-dlp skips (rather than raises on) some failures, e.g. a file over the size limit.
        if log.size_limit_message:
            raise DownloadFailed(friendly_error(log.size_limit_message)) from None
        raise
    filename = safe_filename(entry.get("title"), path.suffix.lstrip("."), "audio" if mode == "audio" else "video")
    return Result(path=path, filename=filename, size=path.stat().st_size)
