import pytest

from noads_server.downloader import friendly_error, safe_filename


@pytest.mark.parametrize(
    "title,ext,expected",
    [
        ("My clip", "mp4", "My clip.mp4"),
        ("a/b\\c:d*e?f\"g<h>i|j", "mp4", "a b c d e f g h i j.mp4"),
        ("  ..hidden.. ", "mp4", "hidden.mp4"),
        ("", "mp4", "video.mp4"),
        (None, "mp3", "video.mp3"),
        ("x" * 200, "mp4", "x" * 80 + ".mp4"),
        ("emoji 🎉 ok", "mp4", "emoji 🎉 ok.mp4"),
        ("../../etc/passwd", "mp4", "etc passwd.mp4"),
        ("ok", "m p4!", "ok.mp4"),
        ("tab\tand\nnewline", "mp4", "tab and newline.mp4"),
    ],
)
def test_safe_filename(title, ext, expected):
    assert safe_filename(title, ext) == expected


def test_safe_filename_never_contains_path_separators():
    for nasty in ["../x", "..\\x", "a/../../b", "\x00evil", "C:\\Windows\\system32"]:
        name = safe_filename(nasty, "mp4")
        assert "/" not in name and "\\" not in name and "\x00" not in name
        assert not name.startswith(".")


@pytest.mark.parametrize(
    "raw,fragment",
    [
        ("ERROR: Unsupported URL: https://example.com/x", "isn't supported"),
        ("ERROR: [Instagram] abc: Login required. Use --cookies", "logged-in"),
        ("ERROR: [Instagram] abc: Instagram sent an empty media response. Use cookies", "logged-in"),
        ("HTTP Error 429: Too Many Requests", "rate-limiting"),
        ("ERROR: [TikTok] 1: Your IP address is blocked from accessing this post", "blocking"),
        ("File is larger than max-filesize (100 bytes)", "size limit"),
        ("ERROR: [TikTok] 1: Video unavailable", "unavailable"),
        ("ERROR: [generic] x: Unable to download webpage: HTTP Error 404: Not Found (caused by <HTTPError 404: Not Found>)", "doesn't exist"),
        ("ERROR: [generic] x: Unable to download webpage: HTTP Error 403: Forbidden (caused by <HTTPError 403: Forbidden>)", "refused"),
    ],
)
def test_friendly_error_maps_known_failures(raw, fragment):
    assert fragment in friendly_error(raw)


def test_friendly_error_strips_ansi_and_prefix_and_truncates():
    out = friendly_error("\x1b[0;31mERROR:\x1b[0m [Foo] 12: something weird " + "x" * 500)
    assert "\x1b" not in out
    assert not out.startswith("ERROR")
    assert len(out) <= 300


def test_friendly_error_never_empty():
    assert friendly_error("") == "The download failed."


def test_friendly_error_drops_internal_exception_tail():
    out = friendly_error("ERROR: Something odd happened (caused by <URLError: [Errno 111] refused>)")
    assert "caused by" not in out and out == "Something odd happened"
