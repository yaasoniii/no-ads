from pathlib import Path

import pytest

from noads_server.config import Settings


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for name in [
        "NOADS_API_KEY", "NOADS_DOWNLOAD_DIR", "NOADS_MAX_FILESIZE_MB", "NOADS_MAX_CONCURRENT",
        "NOADS_MAX_JOBS", "NOADS_JOB_TTL_MINUTES", "NOADS_COOKIES_FILE",
        "NOADS_ALLOW_PRIVATE_HOSTS", "NOADS_CORS_ORIGINS",
    ]:
        monkeypatch.delenv(name, raising=False)


def test_defaults_are_safe():
    s = Settings.from_env()
    assert s.api_key is None
    assert s.allow_private_hosts is False  # the SSRF guard is ON unless explicitly disabled
    assert s.cors_origins == ()
    assert s.cookies_file is None
    assert s.max_filesize_mb == 500 and s.max_concurrent == 2 and s.job_ttl_seconds == 30 * 60


def test_blank_values_from_env_example_mean_unset(monkeypatch):
    # server/.env.example ships these lines empty; docker compose passes them through as "".
    for name in ["NOADS_API_KEY", "NOADS_COOKIES_FILE", "NOADS_DOWNLOAD_DIR", "NOADS_CORS_ORIGINS",
                 "NOADS_MAX_FILESIZE_MB", "NOADS_ALLOW_PRIVATE_HOSTS"]:
        monkeypatch.setenv(name, "  ")
    s = Settings.from_env()
    assert s.api_key is None and s.cookies_file is None and s.cors_origins == ()
    assert s.max_filesize_mb == 500 and s.allow_private_hosts is False


def test_reads_values(monkeypatch):
    monkeypatch.setenv("NOADS_API_KEY", " abc123 ")
    monkeypatch.setenv("NOADS_MAX_FILESIZE_MB", "50")
    monkeypatch.setenv("NOADS_JOB_TTL_MINUTES", "5")
    monkeypatch.setenv("NOADS_COOKIES_FILE", "/run/secrets/cookies.txt")
    monkeypatch.setenv("NOADS_CORS_ORIGINS", "http://a.example, http://b.example,")
    monkeypatch.setenv("NOADS_ALLOW_PRIVATE_HOSTS", "YES")
    s = Settings.from_env()
    assert s.api_key == "abc123"
    assert s.max_filesize_mb == 50 and s.job_ttl_seconds == 300
    assert s.cookies_file == Path("/run/secrets/cookies.txt")
    assert s.cors_origins == ("http://a.example", "http://b.example")
    assert s.allow_private_hosts is True


@pytest.mark.parametrize("name,value", [
    ("NOADS_MAX_FILESIZE_MB", "lots"), ("NOADS_MAX_CONCURRENT", "0"), ("NOADS_JOB_TTL_MINUTES", "-5"),
])
def test_bad_numbers_fail_loudly_at_startup(monkeypatch, name, value):
    monkeypatch.setenv(name, value)
    with pytest.raises(ValueError, match=name):
        Settings.from_env()
