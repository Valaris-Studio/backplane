# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Remote MCP authorization server.

  GET  /.well-known/oauth-authorization-server    -> issuer metadata (RFC 8414)
  GET  /.well-known/oauth-protected-resource/mcp  -> resource metadata (RFC 9728)
  GET  /api/mcp/oauth/authorize  -> validate the client's request, 302 to consent
  GET  /api/mcp/oauth/consent    -> what the signed-in person is asked to approve
  POST /api/mcp/oauth/consent    -> their decision; returns where the browser goes
  POST /api/mcp/oauth/token      -> code or refresh token for tokens
  POST /api/mcp/oauth/revoke     -> a client ends its own connection (RFC 7009)
  POST /api/internal/mcp/introspect -> the MCP service resolves an access token

Mounted only when REMOTE_MCP_ENABLED is on. Discovery, authorize, token and
revoke are deliberately unauthenticated: they are what a client with no
credential uses to obtain one. Consent is the only step a person takes, and it
runs on their ordinary Backplane sign-in.
"""

import re
from urllib.parse import parse_qsl, urlencode

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import forbid_credential_management, get_current_user
from app.core.rate_limit import spend_introspection_budget
from app.core.remote_mcp import (
    public_origin,
    require_remote_mcp_enabled,
    require_service_channel,
)
from app.database import get_db
from app.exceptions import BadRequestError
from app.models.user import User
from app.schemas.mcp_oauth import (
    ConsentDecision,
    ConsentOutcome,
    ConsentScreen,
    IntrospectionRequest,
)
from app.services.mcp_oauth.authorization import CONSENT_UI_PATH, AuthorizationService
from app.services.mcp_oauth.client_metadata import (
    ClientMetadataFetcher,
    get_client_metadata_fetcher,
)
from app.services.mcp_oauth.metadata import (
    AUTHORIZATION_SERVER_METADATA_PATH,
    PROTECTED_RESOURCE_METADATA_PATH,
    authorization_server_metadata,
    protected_resource_metadata,
)
from app.services.mcp_oauth.protocol import (
    AuthorizationRefused,
    Pairs,
    ProtocolResponse,
)
from app.services.mcp_oauth.tokens import TokenService

# A token or revocation request is a handful of short form fields.
MAX_FORM_BYTES = 16 * 1024
FORM_CONTENT_TYPE = "application/x-www-form-urlencoded"
DISCOVERY_CACHE_CONTROL = "public, max-age=300"
NO_STORE = {"Cache-Control": "no-store", "Pragma": "no-cache"}

_SAFE_ERROR_CODE = re.compile(r"[^a-z_]")

switch = [Depends(require_remote_mcp_enabled)]

well_known_router = APIRouter(tags=["remote-mcp"], dependencies=switch)
router = APIRouter(prefix="/api/mcp/oauth", tags=["remote-mcp"], dependencies=switch)
internal_router = APIRouter(
    prefix="/api/internal/mcp", tags=["remote-mcp"], dependencies=switch
)


@well_known_router.get(AUTHORIZATION_SERVER_METADATA_PATH)
async def get_authorization_server_metadata() -> JSONResponse:
    return JSONResponse(
        authorization_server_metadata(),
        headers={"Cache-Control": DISCOVERY_CACHE_CONTROL},
    )


@well_known_router.get(PROTECTED_RESOURCE_METADATA_PATH)
async def get_protected_resource_metadata() -> JSONResponse:
    return JSONResponse(
        protected_resource_metadata(),
        headers={"Cache-Control": DISCOVERY_CACHE_CONTROL},
    )


@router.get("/authorize", response_class=RedirectResponse)
async def authorize(
    request: Request,
    db: AsyncSession = Depends(get_db, scope="function"),
    fetcher: ClientMetadataFetcher = Depends(get_client_metadata_fetcher),
):
    pairs = list(request.query_params.multi_items())
    try:
        target = await AuthorizationService(db, fetcher).begin(pairs)
    except AuthorizationRefused as refused:
        # Unless an operator registered the client and its redirect URI, the
        # person stays on this instance: the request's own redirect_uri is
        # exactly what cannot be trusted before anyone has decided.
        target = refused.redirect_to or _consent_error_url(refused.error)
    return RedirectResponse(url=target, status_code=302, headers=NO_STORE)


@router.get(
    "/consent",
    response_model=ConsentScreen,
    dependencies=[Depends(forbid_credential_management)],
)
async def describe_consent(
    consent_request: str = Query(alias="request", max_length=8192),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
    fetcher: ClientMetadataFetcher = Depends(get_client_metadata_fetcher),
):
    try:
        return await AuthorizationService(db, fetcher).describe(consent_request, user)
    except AuthorizationRefused as refused:
        raise _no_longer_valid(refused) from None


@router.post(
    "/consent",
    response_model=ConsentOutcome,
    dependencies=[Depends(forbid_credential_management)],
)
async def decide_consent(
    decision: ConsentDecision,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
    fetcher: ClientMetadataFetcher = Depends(get_client_metadata_fetcher),
):
    try:
        redirect_to = await AuthorizationService(db, fetcher).decide(decision, user)
    except AuthorizationRefused as refused:
        raise _no_longer_valid(refused) from None
    return ConsentOutcome(redirect_to=redirect_to)


@router.post("/token")
async def token(
    request: Request, db: AsyncSession = Depends(get_db, scope="function")
) -> JSONResponse:
    pairs = await _form_pairs(request)
    if pairs is None:
        return _invalid_form()
    return _rendered(await TokenService(db).token(pairs))


@router.post("/revoke")
async def revoke(
    request: Request, db: AsyncSession = Depends(get_db, scope="function")
) -> JSONResponse:
    pairs = await _form_pairs(request)
    if pairs is None:
        return _invalid_form()
    return _rendered(await TokenService(db).revoke(pairs))


@internal_router.post("/introspect", dependencies=[Depends(require_service_channel)])
async def introspect(
    request: Request,
    body: IntrospectionRequest,
    db: AsyncSession = Depends(get_db, scope="function"),
) -> Response:
    tokens = TokenService(db)
    access = await tokens.live_access_token(body.token, body.resource)
    over_budget = spend_introspection_budget(
        request, access.live.grant.id if access else None
    )
    if over_budget is not None:
        return over_budget
    return JSONResponse(await tokens.introspection(access), headers=NO_STORE)


def _consent_error_url(error: str) -> str:
    code = _SAFE_ERROR_CODE.sub("", error)[:64]
    return f"{public_origin()}{CONSENT_UI_PATH}?{urlencode({'error': code})}"


def _no_longer_valid(refused: AuthorizationRefused) -> BadRequestError:
    return BadRequestError(
        "This connection request is no longer valid. Start again from your agent.",
        error_code="mcp_authorization_refused",
        error_params={"error": refused.error},
    )


async def _form_pairs(request: Request) -> Pairs | None:
    """The form fields of a token or revocation request, or None when the
    request is not a form small enough to be one."""
    media_type = request.headers.get("content-type", "").partition(";")[0].strip()
    declared_length = request.headers.get("content-length", "0")
    if media_type.casefold() != FORM_CONTENT_TYPE or (
        declared_length.isdigit() and int(declared_length) > MAX_FORM_BYTES
    ):
        return None
    body = await request.body()
    if len(body) > MAX_FORM_BYTES:
        return None
    try:
        return parse_qsl(body.decode("utf-8"), keep_blank_values=True)
    except UnicodeDecodeError:
        return None


def _invalid_form() -> JSONResponse:
    # Rendered here, not raised: the platform's error envelope has no top-level
    # `error`, which is the field an OAuth client reads (RFC 6749 §5.2).
    return JSONResponse(
        {
            "error": "invalid_request",
            "error_description": f"Send a {FORM_CONTENT_TYPE} body.",
        },
        status_code=400,
        headers=NO_STORE,
    )


def _rendered(response: ProtocolResponse) -> JSONResponse:
    headers = {
        name: value
        for name, value in response.headers.items()
        if name.casefold() != "content-type"
    }
    return JSONResponse(
        response.body, status_code=response.status_code, headers=headers
    )
