# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The remote MCP in the self-hosted stack: off unless one overlay is added,
and when it is, the service, the backend switch and the proxy route come on
together. Same yaml-parsing style as test_prod_compose_env_drift.py."""

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]
BASE_COMPOSE = REPO_ROOT / "docker-compose.prod.yml"
OVERLAY = REPO_ROOT / "docker-compose.remote-mcp.yml"
NGINX_CONF = REPO_ROOT / "frontend" / "nginx.conf"
START_FRONTEND = REPO_ROOT / "frontend" / "scripts" / "start-frontend.sh"
MCP_DOCKERFILE = REPO_ROOT / "mcp-server" / "Dockerfile"
MCP_DOCKERIGNORE = REPO_ROOT / "mcp-server" / ".dockerignore"
MAIN_DEPLOY = REPO_ROOT / "cloudbuild.yaml"  # export-gated: the public export removes it

SERVICE = "mcp-remote"


def _services(path: Path) -> dict:
    return yaml.safe_load(path.read_text())["services"]


def _location_block(config: str, header: str) -> str:
    assert f"location {header} {{" in config, f"nginx.conf has no `location {header}`"
    return config.split(f"location {header} {{", 1)[1].split("\n    }", 1)[0]


def test_base_stack_keeps_the_remote_mcp_off():
    services = _services(BASE_COMPOSE)

    assert SERVICE not in services
    assert services["backend"]["environment"]["REMOTE_MCP_ENABLED"] == "false"
    # The proxy's /mcp route goes to the backend, which has no such route when
    # the switch is off: nothing answers there but a 404.
    assert "MCP_UPSTREAM_URL" not in services["frontend"]["environment"]


def test_overlay_switches_service_backend_and_route_on_together():
    overlay = _services(OVERLAY)

    assert overlay["backend"]["environment"]["REMOTE_MCP_ENABLED"] == "true"
    assert overlay["frontend"]["environment"]["MCP_UPSTREAM_URL"] == f"http://{SERVICE}:8001"
    service = overlay[SERVICE]
    assert service["build"] == "./mcp-server"
    assert service["environment"]["VALARIS_API_URL"] == "http://backend:8000"
    assert service["environment"]["MCP_PORT"] == "8001"
    assert service["depends_on"]["backend"]["condition"] == "service_healthy"
    assert overlay["frontend"]["depends_on"][SERVICE]["condition"] == "service_healthy"
    assert service.get("healthcheck"), "the remote MCP service needs a healthcheck"


def test_overlay_publishes_no_port_of_its_own():
    """Agents reach /mcp through the same public origin as the app; the
    service listens on the private Compose network only."""
    assert "ports" not in _services(OVERLAY)[SERVICE]


@pytest.mark.parametrize(
    ("service", "variable"),
    [
        ("backend", "REMOTE_MCP_SERVICE_SECRET"),
        (SERVICE, "REMOTE_MCP_SERVICE_SECRET"),
        (SERVICE, "BACKPLANE_URL"),
    ],
)
def test_overlay_refuses_to_start_without_what_it_needs(service, variable):
    value = _services(OVERLAY)[service]["environment"][variable]

    # `${VAR:?message}`: Compose stops before creating anything when unset.
    assert value.startswith(f"${{{variable}:?"), value


def test_proxy_routes_the_mcp_resource_and_its_discovery_ahead_of_the_dotfile_block():
    config = NGINX_CONF.read_text()

    mcp = _location_block(config, "= /mcp")
    discovery = _location_block(config, "^~ /.well-known/oauth-")

    # `=` and `^~` stop nginx before it tries regex locations, so the dotfile
    # refusal (`location ~ /\\.`) and the SPA fallback never see these paths.
    assert "proxy_pass ${MCP_UPSTREAM_URL}/mcp;" in mcp
    assert "proxy_pass ${BACKEND_URL}" in discovery
    # The backend's own switch decides whether discovery exists: never the proxy.
    assert "MCP_UPSTREAM_URL" not in discovery


def test_proxy_serves_the_mcp_resource_when_the_url_ends_in_a_slash():
    """People paste `https://<origin>/mcp/`. The SPA fallback would answer
    that with a 405 and no sign-in challenge, so a client cannot tell the
    server uses OAuth. An internal rewrite keeps the resource at /mcp."""
    slash = _location_block(NGINX_CONF.read_text(), "= /mcp/")

    assert "rewrite ^ /mcp last;" in slash
    assert "proxy_pass" not in slash


@pytest.mark.parametrize("prefix", ["/api/internal/", "/api/delegated/"])
def test_proxy_does_not_expose_the_service_to_backend_channel(prefix):
    """Only the remote MCP service calls these, over the private network.
    They already demand its secret; the public edge does not offer them."""
    block = _location_block(NGINX_CONF.read_text(), f"^~ {prefix}")

    assert "return 404;" in block
    assert "proxy_pass" not in block


def test_proxy_refuses_to_let_other_sites_frame_the_consent_page():
    """A framed consent page could be clicked through from another site on
    auth tiers whose cookie rides into cross-site frames (IAP, trusted proxy)."""
    connect = _location_block(NGINX_CONF.read_text(), "= /-/connect")

    assert "add_header Content-Security-Policy \"frame-ancestors 'none'\" always;" in connect
    assert "add_header X-Frame-Options DENY always;" in connect
    # add_header in a location drops the inherited ones: the SPA's own
    # caching rule has to be restated here.
    assert 'add_header Cache-Control "no-cache" always;' in connect
    assert "try_files /index.html =404;" in connect


def test_proxy_streams_mcp_responses_and_keeps_the_callers_headers():
    mcp = _location_block(NGINX_CONF.read_text(), "= /mcp")

    assert "proxy_buffering off;" in mcp
    assert "proxy_http_version 1.1;" in mcp
    assert "proxy_read_timeout" in mcp
    assert "client_max_body_size" in mcp
    # Authorization rides through untouched; nginx passes it by default, and
    # nothing here may clear or replace it.
    assert "Authorization" not in mcp


def test_frontend_start_fills_the_mcp_upstream_and_defaults_it_to_the_backend():
    script = START_FRONTEND.read_text()
    envsubst = next(line for line in script.splitlines() if "envsubst" in line)

    assert "${MCP_UPSTREAM_URL}" in envsubst
    assert 'MCP_UPSTREAM_URL="${MCP_UPSTREAM_URL:-$BACKEND_URL}"' in script


def test_mcp_service_image_runs_the_remote_entry_point_as_an_unprivileged_user():
    dockerfile = MCP_DOCKERFILE.read_text()

    assert "backplane-mcp-remote" in dockerfile.splitlines()[-1]
    assert "\nUSER " in dockerfile
    ignored = MCP_DOCKERIGNORE.read_text().split()
    for private in (".venv", "tests", "envs", "__pycache__"):
        assert private in ignored


def _docker_compose_available() -> bool:
    if shutil.which("docker") is None:
        return False
    probe = subprocess.run(
        ["docker", "compose", "version"], capture_output=True, text=True, check=False
    )
    return probe.returncode == 0


needs_docker = pytest.mark.skipif(
    not _docker_compose_available(), reason="needs the docker compose CLI"
)

REQUIRED_BASE_ENV = {
    "POSTGRES_PASSWORD": "compose-config-only",
    "OAUTH_STATE_SIGNING_KEY": "compose-config-only",
}


def _compose_config(*files: Path, **environment: str) -> subprocess.CompletedProcess:
    env = {"PATH": os.environ["PATH"], "HOME": os.environ.get("HOME", "/tmp"), **environment}
    command = ["docker", "compose"]
    for file in files:
        command += ["-f", str(file)]
    return subprocess.run(
        [*command, "config", "--format", "json"],
        cwd=REPO_ROOT,
        env=env,
        capture_output=True,
        text=True,
        check=False,
        timeout=60,
    )


@needs_docker
def test_compose_merges_the_overlay_into_one_coherent_stack():
    rendered = _compose_config(
        BASE_COMPOSE,
        OVERLAY,
        **REQUIRED_BASE_ENV,
        BACKPLANE_URL="https://backplane.example",
        REMOTE_MCP_SERVICE_SECRET="s" * 64,
    )

    assert rendered.returncode == 0, rendered.stderr
    services = json.loads(rendered.stdout)["services"]
    assert services["backend"]["environment"]["REMOTE_MCP_ENABLED"] == "true"
    assert services["frontend"]["environment"]["MCP_UPSTREAM_URL"] == "http://mcp-remote:8001"
    assert (
        services[SERVICE]["environment"]["REMOTE_MCP_SERVICE_SECRET"]
        == services["backend"]["environment"]["REMOTE_MCP_SERVICE_SECRET"]
    )
    assert services[SERVICE]["environment"]["BACKPLANE_URL"] == "https://backplane.example"


@needs_docker
@pytest.mark.parametrize("missing", ["REMOTE_MCP_SERVICE_SECRET", "BACKPLANE_URL"])
def test_compose_with_the_overlay_stops_when_a_setting_is_missing(missing):
    environment = {
        **REQUIRED_BASE_ENV,
        "BACKPLANE_URL": "https://backplane.example",
        "REMOTE_MCP_SERVICE_SECRET": "s" * 64,
    }
    del environment[missing]

    rendered = _compose_config(BASE_COMPOSE, OVERLAY, **environment)

    assert rendered.returncode != 0
    assert missing in rendered.stderr


@needs_docker
def test_compose_without_the_overlay_needs_no_remote_mcp_setting():
    rendered = _compose_config(BASE_COMPOSE, **REQUIRED_BASE_ENV)

    assert rendered.returncode == 0, rendered.stderr
    services = json.loads(rendered.stdout)["services"]
    assert SERVICE not in services
    assert services["backend"]["environment"]["REMOTE_MCP_ENABLED"] == "false"


def _backend_deploy_flag(flag: str) -> str:
    """The value of one `--set-...` flag of the main build's backend deploy."""
    deploy = MAIN_DEPLOY.read_text().split("gcloud run deploy ${_BACKEND_SERVICE}", 1)[1]
    deploy = deploy.split("gcloud run deploy", 1)[0]
    line = next(line for line in deploy.splitlines() if line.strip().startswith(flag))
    return line.strip().removeprefix(flag).rstrip(" \\").strip('"')


@pytest.mark.skipif(not MAIN_DEPLOY.exists(), reason="no hosted main deploy in this tree")
def test_main_deploy_keeps_the_remote_mcp_on_with_its_service_secret():
    # --set-env-vars and --set-secrets replace the whole set on every build, so
    # a switch turned on by hand would be gone after the next merge.
    env = _backend_deploy_flag("--set-env-vars=")
    secrets = _backend_deploy_flag("--set-secrets=")

    assert "|REMOTE_MCP_ENABLED=true|" in env
    assert "REMOTE_MCP_SERVICE_SECRET=valaris-remote-mcp-service-secret:latest" in secrets.split(",")
    # With the switch on the backend refuses to start without a consent signing
    # key (remote_mcp_configuration_problems), so a merge would fail its deploy.
    assert "OAUTH_STATE_SIGNING_KEY=valaris-oauth-state-signing-key:latest" in secrets.split(",")
