# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import json
from typing import Annotated

from pydantic import (
    BaseModel,
    Field,
    SecretStr,
    StrictInt,
    field_validator,
    model_validator,
)
from pydantic_settings import BaseSettings, NoDecode
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError


class ContextBudgetCeilings(BaseModel):
    """Instance maxima for opted-in context budgets. Operators may raise or lower
    them; workspace defaults never rise with them, and an inherited workspace
    value above a lowered ceiling is refused, not clamped."""

    model_config = {"extra": "forbid"}

    version: StrictInt = 1
    max_note_body_bytes: StrictInt = Field(1_048_576, gt=0)
    max_note_fetch_bytes: StrictInt = Field(2_097_152, gt=0)
    max_optional_note_bytes: StrictInt = Field(65_536, gt=0)
    max_managed_context_bytes: StrictInt = Field(131_072, gt=0)
    max_invocation_bytes: StrictInt = Field(262_144, gt=0)
    max_sources: StrictInt = Field(32, gt=0)
    max_diagnostic_entries: StrictInt = Field(64, gt=0)
    # Room for the complete fixed reason-count envelope with no entries.
    max_diagnostic_bytes: StrictInt = Field(65_536, ge=512)
    max_json_depth: StrictInt = Field(128, gt=0)
    max_json_nodes: StrictInt = Field(100_000, gt=0)

    @field_validator("version")
    @classmethod
    def _supported_version(cls, version: int) -> int:
        if version != 1:
            raise ValueError("version must be 1")
        return version

    @model_validator(mode="after")
    def _consistent_byte_maxima(self):
        if self.max_note_body_bytes > self.max_note_fetch_bytes:
            raise ValueError("max_note_body_bytes must not exceed max_note_fetch_bytes")
        if not (
            self.max_optional_note_bytes
            <= self.max_managed_context_bytes
            <= self.max_invocation_bytes
        ):
            raise ValueError(
                "max_optional_note_bytes <= max_managed_context_bytes <= max_invocation_bytes"
            )
        return self


class Settings(BaseSettings):
    WORKSPACE_NOTE_DECISION_REQUESTS_ENABLED: bool = True
    DECISION_RECIPIENT_LIMIT: int = Field(12, ge=0)
    DECISION_PAIR_LIMIT: int = Field(3, ge=0)
    # 5433 is the host port dev compose publishes Postgres on
    # (docker-compose.yml maps 5433:5432); containerized deployments always
    # override this via env, so this default exists for native
    # `make dev-backend` runs.
    DATABASE_URL: str = "postgresql+asyncpg://valaris:valaris@localhost:5433/valaris"
    DATABASE_PASSWORD: SecretStr | None = None
    DATABASE_WORK_MEM_MB: int | None = Field(default=None, gt=0)
    CORS_ORIGINS: str = "http://localhost:5173"
    ENV: str = "development"
    GCS_BUCKET: str = ""
    GCS_SA_EMAIL: str = ""
    LOCAL_STORAGE_DIR: str = "data/resources"
    IAP_AUDIENCE: str = ""
    # Opt-in to trusting a proxy-supplied identity header (no signature to
    # verify). Only safe when the backend is reachable exclusively through an
    # authenticating proxy that strips client-supplied copies of the header —
    # otherwise anyone can name themselves anyone. Production refuses to start
    # with neither this nor IAP_AUDIENCE; see create_app's startup gate.
    TRUSTED_PROXY_AUTH: bool = False
    TRUSTED_PROXY_AUTH_HEADER: str = "X-Goog-Authenticated-User-Email"
    # Optional handshake for trusted-proxy mode: when set, requests must also
    # carry X-Backplane-Proxy-Secret with this exact value (the proxy injects
    # it). Defends the identity header against clients that can reach the
    # backend port directly. Empty = handshake off.
    TRUSTED_PROXY_SECRET: str = ""
    # Our own proxies' addresses (comma-separated IPs/CIDRs), peeled off the
    # right of X-Forwarded-For to find the client — e.g. the load balancer's
    # forwarding-rule IP when it fronts Cloud Run through a serverless NEG.
    # Empty is safe: the client resolves to the nearest hop, which an extra
    # unlisted proxy can only collapse into one shared IP, never let a caller
    # choose. See app/core/client_ip.py.
    FORWARDED_TRUSTED_PROXIES: str = ""
    # Shared with an edge proxy (the frontend nginx) that forwards the chain it
    # observed in X-Backplane-Edge-Forwarded-For. Needed where the backend URL
    # is also public: the header alone is forgeable, the secret is what proves
    # the hop. Empty = edge chain ignored.
    EDGE_PROXY_SECRET: str = ""
    # Comma-separated email domains allowed to sign in via IAP / trusted-proxy
    # (API keys and dev mode are exempt). Verifiers prove identity, not
    # membership — this is the tenant boundary. Empty = allow all domains.
    AUTH_ALLOWED_EMAIL_DOMAINS: str = ""
    # Create a User row on first sight of a verified email. Disable for
    # invite-only deployments: unknown emails then get 403 until a row exists.
    AUTH_AUTO_PROVISION: bool = True
    # Email + password login with credentials stored in Backplane's own
    # database (argon2id). ON by default: it is what lets a self-hoster run
    # production with no IdP, no IAP, and no fronting proxy — create_app's
    # startup gate accepts it as a verifier (docs/plans/local-auth.md, L4).
    LOCAL_AUTH_ENABLED: bool = True
    # Generic OIDC login (any IdP with a discovery document: Keycloak,
    # Authentik, Google, Entra, Okta). Empty OIDC_ISSUER = feature off.
    # Discovery, JWKS and endpoints are all derived from the issuer, so there
    # are no per-endpoint knobs to drift out of sync with the IdP.
    OIDC_ISSUER: str = ""
    OIDC_CLIENT_ID: str = ""
    OIDC_CLIENT_SECRET: str = ""
    OIDC_SCOPES: str = "openid email profile"
    # Lifetime of the signed session cookie minted after ANY successful
    # login — local password auth and first-run admin setup included, not
    # just OIDC. Revocation story is expiry-based (no session table), so
    # keep it short.
    OIDC_SESSION_TTL_SECONDS: int = 43200
    # Anonymous instance telemetry. OPT-IN: ships disabled, so a self-hoster
    # who never touches this never phones home. When enabled the payload is an
    # instance id (a one-way hash of DATABASE_URL), the version, and two coarse
    # counts — see app/services/telemetry.py, whose tests assert that nothing
    # identifying can ride along.
    BACKPLANE_TELEMETRY_ENABLED: bool = False
    # No default endpoint: the receiving service does not exist yet, and
    # shipping a URL that 404s would be dishonest. Until one is stood up,
    # enabling telemetry without also setting this is a no-op by construction.
    BACKPLANE_TELEMETRY_ENDPOINT: str = ""
    # Backplane Companion: device pairing (an UNAUTHENTICATED start endpoint),
    # session capture and its retention sweep. Off, every companion, pairing
    # and captured-session route answers 404 as if it never existed, and the
    # retention loop leaves companion data alone. Off by default so an existing
    # deployment only exposes it once an operator opts in.
    COMPANION_ENABLED: bool = False
    # Rich session capture (content bodies beside events). Off, devices get
    # no offer, contents are recorded withheld and new mappings keep the
    # standard default. Flipped in production by commit only: cloudbuild's
    # --set-env-vars wipes out-of-band values.
    RICH_CAPTURE_ENABLED: bool = False
    # Remote MCP: a person connects their own agent over HTTPS, signs in as
    # themselves and authorizes the boards they pick (OAuth 2.1 authorization
    # server plus per-board grants, app/services/mcp_oauth). Off, no discovery
    # document, authorization, token or delegation route is mounted, and the
    # connection wizard keeps the local stdio path. The public origin is
    # FRONTEND_URL: issuer and audience are never derived from request headers.
    REMOTE_MCP_ENABLED: bool = False
    # What the remote MCP service presents to the backend to resolve a caller's
    # access token into that caller's grant. It proves the service, never a
    # person: without a valid access token beside it, it authorizes nothing.
    REMOTE_MCP_SERVICE_SECRET: str = ""
    # Access tokens are short because the refresh rotation is what keeps a
    # connection alive; a refresh token unused for this long ends the connection.
    REMOTE_MCP_ACCESS_TOKEN_TTL_SECONDS: int = Field(default=900, gt=0)
    REMOTE_MCP_REFRESH_TOKEN_TTL_SECONDS: int = Field(default=2_592_000, gt=0)
    # The backplane-mcp version this instance recommends to people's own MCP
    # servers (update notices) and in the connection wizard. Empty uses the
    # version this release was qualified with (app/data/mcp_release.json);
    # `off` recommends nothing; any other value must be a release like 0.10.5.
    MCP_RECOMMENDED_VERSION: str = ""
    # EventBus backend selection (memory | postgres). The bus factory reads the
    # raw env var at module import (the singleton exists before Settings is
    # guaranteed constructed) — this field mirrors it so the knob is documented
    # and the cloudbuild↔Settings drift guard sees it. Values always agree:
    # both read the same environment variable.
    EVENT_BUS_BACKEND: str = "memory"
    # Opt-in for Tier-1 in-process caches (app/core/cache.py) on the memory bus.
    # They are cross-instance-correct only under EVENT_BUS_BACKEND=postgres,
    # where eviction events reach every instance; on the memory bus an eviction
    # is local, so a second instance would serve stale reads. Default False
    # keeps the zero-config deployment pass-through — set it only when the
    # deployment is genuinely single-instance (maxScale=1).
    CACHE_SINGLE_INSTANCE: bool = False
    PORT: int = 8000
    # Operator-facing backend URL baked into exported runner bundles
    # (runner YAML `valaris.api_url` + MCP JSON `VALARIS_API_URL`). Dev
    # default is localhost; prod overrides this via env var so exports
    # are launch-ready without hand-editing. See B13.
    API_URL: str = "http://localhost:8000"
    WS_HEARTBEAT_INTERVAL: int = 30
    WS_PONG_TIMEOUT: int = 10
    GITHUB_TOKEN: str = ""
    GITHUB_API_URL: str = "https://api.github.com"
    # Importing a skill from a public GitHub repository. Turn it off for an
    # install that must not reach the internet. The token is optional: it only
    # lifts GitHub's anonymous limit of 60 metadata calls an hour per IP, and
    # it is sent to api.github.com alone.
    SKILLS_IMPORT_ENABLED: bool = True
    SKILLS_IMPORT_GITHUB_TOKEN: str = ""
    # A JSON file, `{"sources": [...]}`, that replaces the suggested import
    # sources shipped in code. Empty keeps the shipped list.
    SKILLS_IMPORT_SOURCES_FILE: str = ""
    # Per-provider clone/fetch/push tokens, the LAST step of
    # CredentialResolver's chain (a workspace's own git_connection wins first).
    # There is deliberately no cross-provider fallback: a non-github repo with
    # no token here gets none, rather than being handed GITHUB_TOKEN — that
    # older behavior embedded the platform's GitHub PAT into gitlab/gitea clone
    # URLs. Every token here is host-checked before use, so GITEA_TOKEN (which
    # names no canonical host) only ever serves a connection that pins one.
    GITLAB_TOKEN: str = ""
    GITEA_TOKEN: str = ""
    # Kill switch for the last step of CredentialResolver's chain. With it off,
    # a repo whose workspace has no matching git_connection gets NO credential
    # at all rather than silently borrowing the platform's env token — the
    # posture a multi-tenant deployment wants once workspaces own their creds.
    # Default True so single-tenant deployments keep working unchanged.
    ALLOW_GLOBAL_TOKEN_FALLBACK: bool = True
    # Identity used by the backend merge worker when authoring rebase /
    # squash-merge commits. Defaults are safe for dev; prod overrides via env
    # so audit trails attribute the merge to the platform, not the operator.
    GIT_USER_NAME: str = "Backplane Merge Bot"
    GIT_USER_EMAIL: str = "merge-bot@valaris.studio"
    # How long a merge-queue entry may sit in a non-terminal state before board
    # health reports it as stuck. Tuned above a normal merge's wall time so a
    # healthy queue never trips it; the 2aa905f worker-rollback incident sat at
    # `queued` for 70+ minutes with nothing surfacing it.
    MERGE_QUEUE_STALE_THRESHOLD_SECONDS: int = 300
    # Base64-encoded 32-byte Fernet key used by FernetTokenVault to encrypt
    # OAuth access/refresh tokens at rest in `git_connections`. Empty in dev
    # means the vault refuses to encrypt or decrypt — fail loud so we never
    # persist plaintext tokens. Generate with `Fernet.generate_key().decode()`.
    INTEGRATIONS_TOKEN_KEY: str = ""
    # GitHub OAuth App credentials for the multi-provider integrations layer.
    # Empty in dev disables `/api/workspaces/{slug}/oauth/github/start` (the
    # endpoint 503s rather than redirecting nowhere). Provision a GitHub OAuth
    # App with callback `{API_URL}/api/oauth/github/callback`.
    GITHUB_OAUTH_CLIENT_ID: str = ""
    GITHUB_OAUTH_CLIENT_SECRET: str = ""
    # Set when browser traffic and agent API traffic use different origins.
    GITHUB_OAUTH_CALLBACK_URL: str = ""
    # Signing key for the short-lived OAuth state cookie (itsdangerous).
    # Distinct from INTEGRATIONS_TOKEN_KEY because that one is symmetric
    # encryption and this is HMAC signing — different threat models, different
    # rotation cadence. Empty disables the OAuth start endpoint.
    OAUTH_STATE_SIGNING_KEY: str = ""
    # Origin the OAuth callback redirects back to once the connection is
    # persisted. Defaults to the dev Vite origin; production overrides via env
    # to the IAP-fronted Cloud Run host.
    FRONTEND_URL: str = "http://localhost:5173"
    # One JSON object of instance context-budget maxima (see ContextBudgetCeilings);
    # partial objects inherit the rest. Malformed or inconsistent values fail startup.
    # NoDecode: the environment string is decoded below, so an explicit JSON
    # `null` fails instead of being silently dropped; init may pass an object.
    CONTEXT_BUDGET_CEILINGS: Annotated[ContextBudgetCeilings, NoDecode] = Field(
        default_factory=ContextBudgetCeilings
    )

    @field_validator("CONTEXT_BUDGET_CEILINGS", mode="before")
    @classmethod
    def _decode_ceilings(cls, value):
        if isinstance(value, (str, bytes)):
            try:
                value = json.loads(value)
            except ValueError:
                raise ValueError(
                    "CONTEXT_BUDGET_CEILINGS must be a JSON object"
                ) from None
        if value is None:
            raise ValueError("CONTEXT_BUDGET_CEILINGS must be a JSON object")
        return value

    @model_validator(mode="after")
    def validate_forwarded_trusted_proxies(self):
        from app.core.client_ip import parse_trusted_proxies

        try:
            parse_trusted_proxies(self.FORWARDED_TRUSTED_PROXIES)
        except ValueError as exc:
            raise ValueError(f"FORWARDED_TRUSTED_PROXIES: {exc}") from None
        return self

    @model_validator(mode="after")
    def apply_database_password(self):
        if self.DATABASE_PASSWORD is not None:
            try:
                url = make_url(self.DATABASE_URL)
            except ArgumentError:
                raise ValueError("DATABASE_URL must be a valid database URL") from None
            self.DATABASE_URL = url.set(
                password=self.DATABASE_PASSWORD.get_secret_value()
            ).render_as_string(hide_password=False)
        return self

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",")]

    def database_connect_args(self, url: str) -> dict[str, dict[str, str]]:
        """Use the same admitted work memory for requests and startup migrations."""
        if url.startswith("postgresql") and self.DATABASE_WORK_MEM_MB is not None:
            return {"server_settings": {"work_mem": f"{self.DATABASE_WORK_MEM_MB}MB"}}
        return {}

    @property
    def is_development(self) -> bool:
        return self.ENV == "development"

    @property
    def session_cookie_secure(self) -> bool:
        # Secure iff the public origin is https. "Always Secure in production"
        # bricked plain-http self-hosts (http://<lan-ip>:8080): browsers drop
        # Secure cookies over http everywhere except localhost, so a correct
        # login silently bounced back to the form. FRONTEND_URL is the origin
        # browsers actually use (prod compose derives it from BACKPLANE_URL).
        return self.FRONTEND_URL.startswith("https://")

    # extra="ignore": .env is shared with docker compose, which owns keys the
    # backend never reads (POSTGRES_PASSWORD, BACKPLANE_URL, ...). Typo
    # protection for real settings lives in test_env_example_drift.py.
    model_config = {
        "env_file": ".env",
        "env_file_encoding": "utf-8",
        "extra": "ignore",
    }


settings = Settings()
