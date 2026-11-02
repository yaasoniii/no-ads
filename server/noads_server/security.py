"""URL validation.

The server fetches whatever URL a client hands it, which makes it a classic SSRF
target: someone could point it at ``http://169.254.169.254/`` (cloud metadata) or at
services on your home LAN. This module rejects anything that is not a plain http(s)
URL resolving only to publicly routable addresses.

This is a best-effort guard on the *submitted* URL. It cannot see redirects that
yt-dlp follows later, and DNS answers can change between this check and the fetch.
For real isolation, also run the server in a container/network with no route to
anything private (see README).
"""

from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlsplit

MAX_URL_LENGTH = 2048


class UnsafeURLError(ValueError):
    """Raised when a submitted URL must not be fetched. The message is safe to show."""


def _is_public(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    # ``::ffff:127.0.0.1`` style addresses must be judged by the IPv4 address inside.
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def validate_public_url(raw: str, *, allow_private: bool = False) -> str:
    """Return the cleaned URL, or raise :class:`UnsafeURLError`."""
    url = (raw or "").strip()
    if not url:
        raise UnsafeURLError("No link provided.")
    if len(url) > MAX_URL_LENGTH:
        raise UnsafeURLError("That link is too long.")

    try:
        parts = urlsplit(url)
        port = parts.port  # raises ValueError for a bad port
    except ValueError as exc:
        raise UnsafeURLError("That doesn't look like a valid link.") from exc

    if parts.scheme.lower() not in {"http", "https"}:
        raise UnsafeURLError("Only http(s) links are supported.")
    host = parts.hostname
    if not host:
        raise UnsafeURLError("That doesn't look like a valid link.")
    if parts.username or parts.password:
        raise UnsafeURLError("Links with embedded credentials are not allowed.")

    if allow_private:
        return url

    default_port = 443 if parts.scheme.lower() == "https" else 80
    try:
        infos = socket.getaddrinfo(host, port or default_port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise UnsafeURLError("Could not resolve that link's host.") from exc

    addresses = {info[4][0].split("%", 1)[0] for info in infos}
    if not addresses:
        raise UnsafeURLError("Could not resolve that link's host.")
    for address in addresses:
        try:
            ip = ipaddress.ip_address(address)
        except ValueError as exc:
            raise UnsafeURLError("Could not resolve that link's host.") from exc
        if not _is_public(ip):
            raise UnsafeURLError("Links to private or local addresses are not allowed.")
    return url
