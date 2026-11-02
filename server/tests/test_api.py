import threading
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from noads_server.main import create_app

from .conftest import wait_for
from .fakes import FakeDownloader


@pytest.fixture
def fake():
    return FakeDownloader()


@pytest.fixture
def client(settings, fake, monkeypatch):
    # Pretend every hostname resolves to a public address.
    import socket

    monkeypatch.setattr(
        socket, "getaddrinfo", lambda host, port, *a, **k: [(2, 1, 6, "", ("93.184.216.34", port))]
    )
    with TestClient(create_app(settings, fake)) as c:
        yield c


def test_health_is_open_and_reports_versions(client):
    body = client.get("/health").json()
    assert body["status"] == "ok" and body["auth_required"] is False
    assert body["yt_dlp"] and body["version"]


def test_full_flow_video(client, fake):
    r = client.post("/api/jobs", json={"url": "https://www.tiktok.com/@a/video/1"})
    assert r.status_code == 202
    job = r.json()
    assert job["status"] in {"queued", "extracting", "downloading"} and job["mode"] == "video"

    done = wait_for(lambda: (j := client.get(f"/api/jobs/{job['id']}").json())["status"] == "done" and j)
    assert done["title"] == "Funny cat" and done["filesize"] == 1000 and done["progress"] == 1.0

    f = client.get(f"/api/jobs/{job['id']}/file")
    assert f.status_code == 200 and f.content == b"0123456789" * 100
    assert f.headers["content-type"] == "video/mp4"
    # RFC 5987 form, so non-ASCII titles survive too.
    assert "filename*=utf-8''Funny%20cat.mp4" in f.headers["content-disposition"]

    assert client.delete(f"/api/jobs/{job['id']}").status_code == 204
    assert client.get(f"/api/jobs/{job['id']}").status_code == 404
    assert client.get(f"/api/jobs/{job['id']}/file").status_code == 404
    assert fake.calls == [("https://www.tiktok.com/@a/video/1", "video")]


def test_audio_mode_serves_mp3(client):
    job = client.post("/api/jobs", json={"url": "https://x.example/v", "mode": "audio"}).json()
    wait_for(lambda: client.get(f"/api/jobs/{job['id']}").json()["status"] == "done")
    f = client.get(f"/api/jobs/{job['id']}/file")
    assert f.headers["content-type"] == "audio/mpeg"


def test_file_supports_range_requests(client):
    job = client.post("/api/jobs", json={"url": "https://x.example/v"}).json()
    wait_for(lambda: client.get(f"/api/jobs/{job['id']}").json()["status"] == "done")
    part = client.get(f"/api/jobs/{job['id']}/file", headers={"Range": "bytes=0-9"})
    assert part.status_code == 206 and part.content == b"0123456789"


def test_error_job_surfaces_message_and_410_on_file(settings, monkeypatch):
    import socket

    monkeypatch.setattr(
        socket, "getaddrinfo", lambda host, port, *a, **k: [(2, 1, 6, "", ("93.184.216.34", port))]
    )
    with TestClient(create_app(settings, FakeDownloader(fail="Private video."))) as c:
        job = c.post("/api/jobs", json={"url": "https://x.example/v"}).json()
        err = wait_for(lambda: (j := c.get(f"/api/jobs/{job['id']}").json())["status"] == "error" and j)
        assert err["error"] == "Private video."
        gone = c.get(f"/api/jobs/{job['id']}/file")
        assert gone.status_code == 410 and "Private video." in gone.json()["detail"]


def test_file_before_done_is_409(settings, monkeypatch):
    import socket

    monkeypatch.setattr(
        socket, "getaddrinfo", lambda host, port, *a, **k: [(2, 1, 6, "", ("93.184.216.34", port))]
    )
    gate = threading.Event()
    with TestClient(create_app(settings, FakeDownloader(gate=gate))) as c:
        job = c.post("/api/jobs", json={"url": "https://x.example/v"}).json()
        wait_for(lambda: c.get(f"/api/jobs/{job['id']}").json()["progress"] > 0)
        assert c.get(f"/api/jobs/{job['id']}/file").status_code == 409
        gate.set()


@pytest.mark.parametrize(
    "payload",
    [
        {"url": "http://127.0.0.1/x"},
        {"url": "file:///etc/passwd"},
        {"url": ""},
        {"url": "https://user:pw@x.example/v"},
    ],
)
def test_unsafe_urls_rejected_with_400(client, payload, monkeypatch):
    import socket

    real = lambda host, port, *a, **k: [  # noqa: E731
        (2, 1, 6, "", ("127.0.0.1" if host == "127.0.0.1" else "93.184.216.34", port))
    ]
    monkeypatch.setattr(socket, "getaddrinfo", real)
    r = client.post("/api/jobs", json=payload)
    assert r.status_code == 400 and r.json()["detail"]


def test_validation_errors(client):
    assert client.post("/api/jobs", json={}).status_code == 422
    assert client.post("/api/jobs", json={"url": "https://x.example", "mode": "gif"}).status_code == 422


def test_unknown_job_404(client):
    assert client.get("/api/jobs/nope").status_code == 404
    assert client.delete("/api/jobs/nope").status_code == 204  # idempotent


def test_busy_server_returns_429(settings, monkeypatch):
    import socket

    monkeypatch.setattr(
        socket, "getaddrinfo", lambda host, port, *a, **k: [(2, 1, 6, "", ("93.184.216.34", port))]
    )
    gate = threading.Event()
    with TestClient(create_app(replace(settings, max_jobs=1), FakeDownloader(gate=gate))) as c:
        assert c.post("/api/jobs", json={"url": "https://x.example/1"}).status_code == 202
        r = c.post("/api/jobs", json={"url": "https://x.example/2"})
        assert r.status_code == 429
        gate.set()


class TestAuth:
    @pytest.fixture
    def secured(self, settings, monkeypatch):
        import socket

        monkeypatch.setattr(
            socket, "getaddrinfo", lambda host, port, *a, **k: [(2, 1, 6, "", ("93.184.216.34", port))]
        )
        with TestClient(create_app(replace(settings, api_key="s3cret"), FakeDownloader())) as c:
            yield c

    def test_health_stays_open_but_announces_auth(self, secured):
        assert secured.get("/health").json()["auth_required"] is True

    @pytest.mark.parametrize("headers", [{}, {"X-API-Key": "wrong"}, {"X-API-Key": ""}])
    def test_rejects_missing_or_wrong_key_on_every_endpoint(self, secured, headers):
        assert secured.post("/api/jobs", json={"url": "https://x.example"}, headers=headers).status_code == 401
        assert secured.get("/api/jobs/abc", headers=headers).status_code == 401
        assert secured.get("/api/jobs/abc/file", headers=headers).status_code == 401
        assert secured.delete("/api/jobs/abc", headers=headers).status_code == 401

    def test_accepts_right_key(self, secured):
        h = {"X-API-Key": "s3cret"}
        r = secured.post("/api/jobs", json={"url": "https://x.example/v"}, headers=h)
        assert r.status_code == 202
        wait_for(lambda: secured.get(f"/api/jobs/{r.json()['id']}", headers=h).json()["status"] == "done")
        assert secured.get(f"/api/jobs/{r.json()['id']}/file", headers=h).status_code == 200


def test_cors_only_when_configured(settings):
    with TestClient(create_app(settings, FakeDownloader())) as c:
        r = c.options("/api/jobs", headers={"Origin": "http://localhost:8081", "Access-Control-Request-Method": "POST"})
        assert "access-control-allow-origin" not in r.headers
    with TestClient(create_app(replace(settings, cors_origins=("http://localhost:8081",)), FakeDownloader())) as c:
        r = c.options(
            "/api/jobs",
            headers={
                "Origin": "http://localhost:8081",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "X-API-Key",
            },
        )
        assert r.headers["access-control-allow-origin"] == "http://localhost:8081"
