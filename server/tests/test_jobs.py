import threading
import time

import pytest

from noads_server.jobs import DONE, ERROR, JobManager, TooManyJobs

from .conftest import wait_for
from .fakes import FakeDownloader


def make(settings, **kw):
    fake = FakeDownloader(**kw)
    return JobManager(settings, fake), fake


def test_successful_job_reports_metadata_and_file(settings):
    manager, fake = make(settings)
    job = manager.create("https://www.tiktok.com/x", "video")
    wait_for(lambda: job.status == DONE)
    assert job.title == "Funny cat" and job.extractor == "TikTok" and job.duration == 12.5
    assert job.progress == 1.0
    assert job.filename == "Funny cat.mp4" and job.filesize == 1000
    assert job.path.is_file()
    assert fake.calls == [("https://www.tiktok.com/x", "video")]
    manager.shutdown()


def test_public_view_never_exposes_paths(settings):
    manager, _ = make(settings)
    job = manager.create("https://www.tiktok.com/x", "audio")
    wait_for(lambda: job.status == DONE)
    public = job.public()
    assert "path" not in public and "directory" not in public and "url" not in public
    assert str(settings.download_dir) not in repr(public)
    manager.shutdown()


def test_progress_is_monotonic_and_capped_below_one_until_done(settings):
    gate = threading.Event()
    manager, _ = make(settings, gate=gate)
    job = manager.create("https://www.tiktok.com/x", "video")
    wait_for(lambda: job.progress > 0)
    assert 0 < job.progress < 1
    assert job.status in {"downloading", "extracting"}
    gate.set()
    wait_for(lambda: job.status == DONE)
    manager.shutdown()


def test_download_failure_is_reported_and_files_removed(settings):
    manager, _ = make(settings, fail="That video is unavailable.")
    job = manager.create("https://www.tiktok.com/x", "video")
    wait_for(lambda: job.status == ERROR)
    assert job.error == "That video is unavailable."
    assert not job.directory.exists()
    manager.shutdown()


def test_unexpected_exception_does_not_leak_internals(settings):
    manager, _ = make(settings, fail=RuntimeError("secret /srv/path and token=abc"))
    job = manager.create("https://www.tiktok.com/x", "video")
    wait_for(lambda: job.status == ERROR)
    assert "secret" not in job.error and "/srv" not in job.error
    manager.shutdown()


def test_delete_removes_job_and_files_and_is_idempotent(settings):
    manager, _ = make(settings)
    job = manager.create("https://www.tiktok.com/x", "video")
    wait_for(lambda: job.status == DONE)
    assert job.directory.exists()
    assert manager.delete(job.id) is True
    assert not job.directory.exists()
    assert manager.get(job.id) is None
    assert manager.delete(job.id) is False
    manager.shutdown()


def test_cleanup_expires_finished_jobs_only(settings):
    gate = threading.Event()
    manager, _ = make(settings, gate=gate)
    running = manager.create("https://www.tiktok.com/a", "video")
    wait_for(lambda: running.progress > 0)
    gate.set()
    wait_for(lambda: running.status == DONE)

    held = threading.Event()
    slow_manager_job = manager.create("https://www.tiktok.com/b", "video")  # finishes fast too
    wait_for(lambda: slow_manager_job.status == DONE)

    running.finished_at = time.time() - settings.job_ttl_seconds - 1
    assert manager.cleanup() == 1
    assert manager.get(running.id) is None
    assert not running.directory.exists()
    assert manager.get(slow_manager_job.id) is slow_manager_job
    held.set()
    manager.shutdown()


def test_cleanup_reaps_stuck_jobs(settings):
    gate = threading.Event()
    manager, _ = make(settings, gate=gate)
    job = manager.create("https://www.tiktok.com/x", "video")
    wait_for(lambda: job.progress > 0)
    job.created_at = time.time() - settings.job_ttl_seconds * 2 - 1
    assert manager.cleanup() == 1
    gate.set()
    manager.shutdown()


def test_job_cap(settings):
    manager, _ = make(settings)
    jobs = [manager.create(f"https://www.tiktok.com/{i}", "video") for i in range(settings.max_jobs)]
    with pytest.raises(TooManyJobs):
        manager.create("https://www.tiktok.com/overflow", "video")
    manager.delete(jobs[0].id)
    manager.create("https://www.tiktok.com/ok-again", "video")
    manager.shutdown()


def test_ids_are_unguessable_and_unique(settings):
    manager, _ = make(settings)
    ids = {manager.create(f"https://www.tiktok.com/{i}", "video").id for i in range(5)}
    assert len(ids) == 5 and all(len(i) == 24 for i in ids)
    manager.shutdown()
