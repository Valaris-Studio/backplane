# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import asyncio
import hmac
import json
import ssl
import uuid
from datetime import datetime, timedelta, timezone

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

from app.repositories.webhooks.webhook import WebhookRepository
from app.services.webhooks.event_emitter import EventEmitter

RECEIVER_HOST = "receiver.example.test"


def _receiver_tls(tmp_path):
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, RECEIVER_HOST)])
    now = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=1))
        .not_valid_after(now + timedelta(hours=1))
        .add_extension(
            x509.SubjectAlternativeName([x509.DNSName(RECEIVER_HOST)]), critical=False
        )
        .sign(key, hashes.SHA256())
    )
    pem = tmp_path / "receiver.pem"
    pem.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    key_path = tmp_path / "receiver.key"
    key_path.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(pem, key_path)
    return context, pem


async def test_live_and_manual_deliveries_reach_a_tls_receiver_signed(
    db_session, test_user, test_workspace, tmp_path, monkeypatch
):
    context, pem = _receiver_tls(tmp_path)
    monkeypatch.setenv("SSL_CERT_FILE", str(pem))
    server_names = []
    context.set_servername_callback(lambda sock, name, ctx: server_names.append(name))
    received = []

    async def receive(reader, writer):
        try:
            request_line = await reader.readline()
            headers = {}
            while (line := await reader.readline()).strip():
                name, value = line.decode().strip().split(":", 1)
                headers[name.lower()] = value.strip()
            body = await reader.readexactly(int(headers["content-length"]))
            received.append((request_line, headers, body))
            writer.write(
                b"HTTP/1.1 202 Accepted\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            )
            await writer.drain()
        finally:
            writer.close()
            await writer.wait_closed()

    async with await asyncio.start_server(
        receive, "127.0.0.1", 0, ssl=context
    ) as server:
        port = server.sockets[0].getsockname()[1]
        url = f"https://{RECEIVER_HOST}:{port}/receive?key=sample"

        def resolve(destination):
            assert destination == url
            return "127.0.0.1"

        monkeypatch.setattr(
            "app.services.webhooks.event_emitter.public_delivery_address", resolve
        )
        hook = await WebhookRepository(db_session).create(
            id=uuid.uuid4(),
            workspace_id=test_workspace.id,
            created_by_id=test_user.id,
            url=url,
            events=["execution.started"],
            secret="socket-secret",
            payload_format="generic",
        )
        emitter = EventEmitter(db_session)
        assert (await emitter.send_test(hook))["status_code"] == 202
        (live,) = await emitter.emit(
            test_workspace.id, "execution.started", {"execution_id": "one"}
        )
        assert live["delivered"] is True

    assert server_names == [RECEIVER_HOST, RECEIVER_HOST]
    assert [json.loads(b)["event"] for _, _, b in received] == [
        "webhook.test",
        "execution.started",
    ]
    for request_line, headers, body in received:
        assert request_line == b"POST /receive?key=sample HTTP/1.1\r\n"
        assert headers["host"] == f"{RECEIVER_HOST}:{port}"
        digest = hmac.digest(b"socket-secret", body, "sha256").hex()
        assert headers["x-webhook-signature-256"] == f"sha256={digest}"
        assert headers["x-webhook-event"] == json.loads(body)["event"]
