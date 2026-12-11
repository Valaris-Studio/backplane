# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import ipaddress
import socket
from urllib.parse import urlsplit

from app.config import settings
from app.exceptions import BadRequestError


def _is_blocked_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return not ip.is_global or ip.is_multicast


def _resolve_delivery_address(url: str) -> str | None:
    try:
        parts = urlsplit(url)
        host = parts.hostname
        port = parts.port
    except ValueError as exc:
        raise BadRequestError(
            "Invalid webhook URL", error_code="invalid_webhook_url"
        ) from exc

    allowed_schemes = {"https", "http"} if settings.is_development else {"https"}
    if parts.scheme.lower() not in allowed_schemes:
        raise BadRequestError(
            "Webhook URL must use https"
            + (" or http (development only)" if settings.is_development else ""),
            error_code="invalid_webhook_url",
        )
    if not host:
        raise BadRequestError(
            "Webhook URL must include a host", error_code="invalid_webhook_url"
        )

    try:
        resolved = socket.getaddrinfo(host, port, proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        # A receiver may be provisioned after registration. Delivery must resolve it.
        return None
    except (UnicodeError, ValueError) as exc:
        raise BadRequestError(
            "Invalid webhook host", error_code="invalid_webhook_url"
        ) from exc

    addresses = [sockaddr[0] for *_, sockaddr in resolved]
    if any(_is_blocked_ip(ipaddress.ip_address(address)) for address in addresses):
        raise BadRequestError(
            "Webhook URL resolves to a disallowed address",
            error_code="invalid_webhook_url",
        )
    return addresses[0] if addresses else None


def validate_delivery_url(url: str) -> None:
    _resolve_delivery_address(url)


def public_delivery_address(url: str) -> str:
    address = _resolve_delivery_address(url)
    if address is None:
        raise BadRequestError(
            "Webhook host did not resolve", error_code="invalid_webhook_url"
        )
    return address
