import socket

import pytest

from noads_server.security import UnsafeURLError, validate_public_url


def fake_dns(mapping):
    def getaddrinfo(host, port, *args, **kwargs):
        if host not in mapping:
            raise socket.gaierror("nope")
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port)) for ip in mapping[host]]

    return getaddrinfo


@pytest.fixture(autouse=True)
def dns(monkeypatch):
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        fake_dns(
            {
                "www.tiktok.com": ["23.45.67.89"],
                "vm.tiktok.com": ["104.16.1.1"],
                "evil.example": ["10.0.0.5"],
                "mixed.example": ["93.184.216.34", "192.168.1.10"],
                "meta.example": ["169.254.169.254"],
                "lo.example": ["127.0.0.1"],
            }
        ),
    )


@pytest.mark.parametrize(
    "url",
    [
        "https://www.tiktok.com/@user/video/7234567890123456789",
        "https://vm.tiktok.com/ZMabc123/",
        "  http://www.tiktok.com/x  ",
    ],
)
def test_accepts_public_links(url):
    assert validate_public_url(url) == url.strip()


@pytest.mark.parametrize(
    "url",
    [
        "",
        "   ",
        "not a url",
        "ftp://www.tiktok.com/x",
        "file:///etc/passwd",
        "javascript:alert(1)",
        "https://user:pw@www.tiktok.com/x",
        "https:///nohost",
        "https://www.tiktok.com:99999/x",
        "https://" + "a" * 3000 + ".com",
    ],
)
def test_rejects_malformed_or_unsupported_schemes(url):
    with pytest.raises(UnsafeURLError):
        validate_public_url(url)


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1/x",
        "http://localhost/x",
        "http://[::1]/x",
        "http://[::ffff:127.0.0.1]/x",
        "http://10.1.2.3/x",
        "http://192.168.0.1/x",
        "http://172.16.5.5/x",
        "http://169.254.169.254/latest/meta-data/",
        "http://0.0.0.0/x",
        "http://evil.example/x",  # public-looking name -> private IP
        "http://mixed.example/x",  # one bad address is enough to refuse
        "http://meta.example/x",
        "http://lo.example/x",
    ],
)
def test_rejects_private_and_local_targets(url, monkeypatch):
    if "localhost" in url:
        monkeypatch.setattr(socket, "getaddrinfo", fake_dns({"localhost": ["127.0.0.1"]}))
    with pytest.raises(UnsafeURLError):
        validate_public_url(url)


def test_unresolvable_host_is_rejected():
    with pytest.raises(UnsafeURLError, match="resolve"):
        validate_public_url("https://does-not-exist.example/x")


def test_allow_private_skips_dns_check():
    assert validate_public_url("http://127.0.0.1:8000/v.mp4", allow_private=True) == (
        "http://127.0.0.1:8000/v.mp4"
    )


def test_allow_private_still_requires_http_scheme():
    with pytest.raises(UnsafeURLError):
        validate_public_url("file:///etc/passwd", allow_private=True)
