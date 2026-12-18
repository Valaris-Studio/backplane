# Changelog

All notable changes to `backplane-mcp` are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/).

## [0.10.5] - TODO(publish-date)

### Added

- Every request to the Backplane API carries `X-Backplane-MCP-Version` with
  this server's version, so the Backplane instance can tell when an install is
  behind the version it recommends. Signed storage upload URLs never receive it.
- Update notice. On the first tool call of a session the server asks the
  Backplane instance once, in the background, whether it recommends a newer
  `backplane-mcp`: the `mcp_update` field of `GET /api/me`, which `whoami`
  returns as is. When it does, the first successful tool result after the
  answer carries one extra text block, once per session:
  `[Backplane MCP update] <message>`. The message names the version to set in
  the MCP client configuration and asks the agent to tell the person. The block
  comes after the tool's own content; `isError`, structured content and the
  invocation record are unchanged. It is never added to a failed result, to the
  private Resolution center and decision tools, or when `VALARIS_MCP_ALLOWLIST`
  is set (a runner chooses its own version). Nothing updates by itself. The
  check never runs at startup and never delays or fails a tool call.
- `get_server_info` reports:
  - `update`: `{"status": "available", "running_version", "recommended_version",
    "message"}`, `{"status": "current"}` or `{"status": "unknown", "reason"}`.
    A backend without the field reports `current`; an unreachable backend or a
    refused request reports `unknown` with a short reason. A server started with
    `MCP_TRANSPORT=streamable-http` does not check, because its operator updates it.
  - `process_started_at`: when this process started (ISO 8601, UTC).
  - `toolsets.startup`: `{"env_var": "VALARIS_MCP_TOOLSETS", "value",
    "allowlist_set"}`, the toolsets value exactly as this process received it
    (`null` when unset). `enable_toolsets` never changes it.

### Changed

- On a shared delivery limit, `request_decision` preserves the API error
  and adds guidance for keeping a private draft and retrying with approval.
- The `toolsets.hint` of `get_server_info` and the `_hint` of `enable_toolsets`
  say that the startup environment belongs in the definition that actually
  launches this server: when two definitions have the same server name, one
  takes precedence (for example a Claude Code local-scope entry;
  `claude mcp get <name>` shows the one in use). No tool description changed.

### Upgrade notes

- Once 0.10.5 is on PyPI, install `backplane-mcp==0.10.5` and restart the
  MCP server/connection. The notice needs a Backplane that reports `mcp_update`
  on `GET /api/me`. Against an older backend the server works as before and
  `update.status` reads `current`. Hosted OAuth connections are unchanged.
  Deprecated alias removal remains postponed to 0.11.0.

## [0.10.4] - 2026-12-11

### Added

- `get_my_resolution_center` accepts `questions`, `paused_questions`,
  `sent_questions` and `question_history` in addition to watches and approvals.
  Use the section's cursor to read its next page.
- `create_webhook` and `update_webhook` accept a destination name and a
  `payload_format` of `generic`, `slack` or `teams`.
- `request_decision` asks a workspace member to decide on a card or note, sent
  as the person in one call, with no confirmation step in the web app. Backplane
  records that an agent sent it and through which key or connection, and shows
  the person asked that name. The receipt carries the request `id`, a `url` to
  it in the Resolution center and `delivery`: `sent`, or `already_sent` when the
  same request had already been sent. With a personal key, the same open
  question to the same person about the same source is never sent twice;
  `client_request_id` is optional and keeps a retry from asking again after the
  request was answered. The responder is a member's user id,
  email or name. When several members match, nothing is sent and the refusal
  keeps `error_code` `decision_responder_ambiguous` with its candidates, so the
  agent can ask the person and call again. `request_approval` is unchanged.
- `get_decision_request` reads one request with its outcome, answer and
  resolution note.
- Remote connections (HTTPS with OAuth) that hold the new `decisions:request`
  permission are offered `request_decision` and `get_decision_request` on the
  cards, and notes on cards, of their boards, and their
  `get_my_resolution_center` includes the decision sections. Without the
  permission, `questions` reads `unsupported` with a hint on how the person
  allows it. Remote `request_decision` requires `client_request_id`, a UUID
  generated once per request: a retry with the same value returns the same
  request with no second notification.
- Like the other Resolution center tools, the decision tools leave no shared
  invocation record.

### Changed

- The default interactive hand no longer carries `delete_resource`; it left to
  make room for `request_decision`. Enable the `resources` toolset to get it
  back: `VALARIS_MCP_TOOLSETS=default,resources` at startup, or
  `enable_toolsets(toolset_ids=["resources"])` in a session.
- `get_decision_request` is in the `activity` toolset but outside the default
  hand, because `get_my_resolution_center` already carries each outcome in
  `sent_questions` and `question_history`. Enable it with
  `VALARIS_MCP_TOOLSETS=default,activity` or
  `enable_toolsets(toolset_ids=["activity"])`.
- Usage detail in a few tool and parameter descriptions moved to the in-app
  reference, so the listing stays within its byte budget. No tool or parameter
  was renamed or removed.

### Security

- Webhook tool calls omit argument, result and error summaries from client
  invocation records to protect destination URLs.

### Upgrade notes

- Use a backend that serves workspace webhooks and personal decision sections
  before testing these tools. Deprecated alias removal remains postponed to 0.11.0.
- `request_decision` and `get_decision_request` require a backend that serves
  `POST /api/workspaces/{slug}/boards/{board_id}/decision-requests` and
  `POST /api/workspaces/{slug}/decision-requests`. Install
  `backplane-mcp==0.10.4` and restart the personal MCP connection.
- Answering stays in the Backplane web app: only the named responder answers,
  signed in there, and no MCP tool answers, declines or closes a decision
  request.

## [0.10.3] - 2026-12-08

### Added

- Personal agents can use `get_my_resolution_center` to read private watches and shared approvals they can decide. Select an ask from a delivered mention with `create_personal_watch`, then edit, close, reopen or remove it with `update_personal_watch` and `delete_personal_watch`. Tracking is private to the person who selected the ask.

### Upgrade notes

- Upgrade the backend to a version serving `/api/me/resolution-center`, install `backplane-mcp==0.10.3` and restart the personal MCP connection.
- Deprecated alias removal remains postponed to 0.11.0.

## [0.10.2] - 2026-12-08

### Added

- The default interactive toolset includes `get_my_briefing`. Supply start and end timestamps with offsets to review mentions and changes across accessible workspaces, alongside approvals you can decide now. Narrow to one workspace or continue one section at a time.

### Upgrade notes

- Upgrade the backend to a version serving `/api/me/briefing`, install `backplane-mcp==0.10.2` and restart the personal connection.
- Deprecated alias removal remains postponed to 0.11.0.

## [0.10.1] - 2026-11-30

### Changed

- `propose_skill` called from a person's session saves through `save_skill`
  and says so in its `_hint`, instead of failing. With `base_version`, files
  the call does not send are kept, as in `save_skill`. Other refusals are
  unchanged.
- The server instructions and the `implement`, `ship` and `improve_skill`
  prompts say that people's sessions use `save_skill` and `propose_skill` is
  for runners.
- Removal of the deprecated aliases remains postponed to 0.11.0.

### Upgrade notes

- Saving a person's proposal needs a platform release that refuses it with
  `use_save_skill`. On an older platform the old refusal passes through
  unchanged.
- Install `backplane-mcp==0.10.1` and restart the MCP server/connection.
  No tool or parameter changes; keep credentials, toolsets and allowlists.

## [0.10.0] - 2026-11-30

### Added

- `save_skill` creates a skill or saves a new version of one through a single
  call. A person or interactive agent with skill rights publishes directly; a
  runner's save waits for approval by a workspace member with skill rights.
  The result carries the backend status (`published`, `pending_review` or
  `unchanged`) and a one-line `_hint`. A stale `base_version` returns the
  current version and asks the agent to read the skill again.
- `restore_skill` republishes an earlier published version's files as a new
  version and reports `restored` or `unchanged`.
- `import_skill` imports a skill from a public GitHub repository as an
  unpublished draft. Without `path` it only lists the candidates found in the
  source; with `path` it returns the backend's import receipt. It sits in the
  `skills` toolset.
- Backend errors keep the backend's `context` when it has one, for example
  `suggested_slug` on a taken slug or `files` on an oversized skill.
- `get_skill` gains `history` with `before_version` paging (20 versions per
  page: version, status, author, credential kind, reason, creation time and
  restored-from version) and `diff_from` for a per-file diff. Truncated files
  are marked `truncated`, and every file keeps its `sha256`, `size` and
  `executable` manifest fields.
- Prompts `skill_from_thread` and `improve_skill` guide an agent from a
  conversation to a saved skill.

### Changed

- `propose_skill` accepts `reason` and `base_version` and no longer accepts
  `name` and `description`, which the backend ignored: `SKILL.md` frontmatter
  is authoritative. Its response keeps `approval_id` and `status`.
- Server instructions and the `implement` and `ship` prompts describe the
  current rule for skill authoring instead of a human-only flow.
- `set_skill_binding`, `remove_skill_binding` and `restore_skill` state that
  agent-linked keys are refused.
- Removal of the deprecated aliases is postponed to 0.11.0.

### Upgrade notes

- Upgrade the backend first: `save_skill` requires the
  `/skills/{slug}/save` route and fails on an older backend.
- `save_skill` is in the default hand. `restore_skill` and `import_skill` sit
  in the `skills` toolset, outside it. Call
  `enable_toolsets(toolset_ids=["skills"])` or start the server with
  `VALARIS_MCP_TOOLSETS=default,skills`. A runner allowlist must name
  `save_skill` for a stage to use it.
- `get_card_verdict`, `get_upload_url`, `reorder_columns` and
  `create_workspace` left the default hand to make room for `save_skill`. Call
  `enable_toolsets` with `card-dependencies`, `resources`, `columns` or
  `workspaces` first, or name those toolsets in `VALARIS_MCP_TOOLSETS`.
- The `init_project` prompt enables the `collaboration` and `workspaces`
  toolsets before it creates channels, repos and members.
- Remove `name` and `description` from `propose_skill` calls.
- Install `backplane-mcp==0.10.0`, restart the MCP server/connection and
  verify its refreshed schema. Keep credentials, toolsets and allowlists.

## [0.9.5] - 2026-11-03

### Added

- `get_card(include_context=True)` adds a read-only `bootstrap` snapshot at
  claim time. It labels directives as instructions, human notes as authored
  content, and agent work and evidence as quoted data, not instructions. Its
  version 0 manifest records included and omitted identities and authorized
  digests. No captured sessions, execution or delivery receipt are required.
- `get_project_context` includes whole pinned-note bodies when they fit its
  32,000-character budget. Omissions retain selected identities and digests;
  unauthorized entries expose counts only. A briefing that cannot preserve
  complete provenance returns `context_budget_exceeded`.
- Server instructions and the pickup prompt name the snapshot call at claim time.

### Changed

- Pinning is a human act: agent credentials cannot pin, unpin or edit pinned
  notes. Context labels use stored author and pin attribution; legacy notes
  remain labelled as unknown author.

- `update_note` and its supported aliases commit content and metadata together
  through the shared note-edit service. Optional expected revision/digest and
  request IDs support conflict checks and safe retries; no-op edits create no
  revision. Receipts distinguish the current revision from the applied edit.
- Note edits require a backend with the atomic `/notes/{note_id}/edit` route.
  Older backends return an error rather than falling back to separate writes.
  Existing credentials, toolsets and allowlists remain applicable.

### Upgrade notes

- Upgrade the backend first. Snapshot reads require backend support for
  `get_card`'s `include_context` parameter, and note edits require the atomic
  `/notes/{note_id}/edit` route. This package does not upgrade a self-hosted backend.
  An older backend may ignore the context parameter: verify that the response
  includes `context.purpose="bootstrap"` and `context.manifest.schema_version=0`.
- Install `backplane-mcp==0.9.5`, restart the MCP server/connection and verify
  its refreshed schema. Keep credentials, toolsets and allowlists. Existing
  deprecated aliases remain supported until 0.10.0. No runner upgrade is included.

## [0.9.4] - 2026-10-15

### Security

- Require MCP SDK 1.30.0 or later in the supported 1.x series to address
  [CVE-2026-59951](https://github.com/modelcontextprotocol/python-sdk/security/advisories/GHSA-84m7-p3x7-pcfv).
  Stateful Streamable HTTP sessions now have finite idle and capacity limits,
  and ended or refused sessions release their state. Stdio is unaffected by
  this advisory.

### Upgrade notes

- Upgrade the package to 0.9.4 and restart the MCP server/connection. Preserve
  credentials, toolsets and allowlists; the tool catalog is unchanged.
- MCP releases independently of the platform. Operators running MCP from an
  older platform source archive should use the 0.9.4 package or
  `mcp-server-v0.9.4` source. Existing platform archives retain their original
  lockfiles; this fix does not require replacing the platform or Companion.

## [0.9.3] - 2026-10-15

### Added

- `create_note` accepts optional `client_request_id` and `excerpt_source` for
  a reviewed session excerpt. Supply a board, the reviewed note content, a UUID
  retry key and source item IDs with their SHA-256 digests. The backend checks
  source ownership, current destination access and source freshness. Retrying
  the same request preserves the original note instead of creating a duplicate.
  Sharing the note does not grant access to the private source session.

### Upgrade notes

- Excerpt saves require a matching backend with the board-scoped
  `/notes/from-excerpt` route. An older backend returns an error; the tool never
  falls back to an ordinary note save that would lose provenance or retry safety.
  Calls without either excerpt field keep their existing note-creation behavior.
- No credential, toolset, allowlist or technical `valaris` namespace changes are
  required. Restart the MCP server/connection so clients refresh the tool schema.
  Existing deprecated aliases remain available until 0.10.0.

## [0.9.2] - 2026-10-07

### Added

- `upload_resource` uploads a file and registers it as a resource in one call:
  the server asks for an upload URL, PUTs the bytes and creates the resource,
  so an agent needs no shell and never handles a signed URL. Pass `path` (a
  local file, stdio transport only, up to 25 MiB) or `content_base64` (up to
  5 MiB; a `data:` URL is accepted), plus `filename`, and optionally
  `content_type`, `board_id`, `parent_id` and `description`. The result is the
  resource with `content_url` and `embed_markdown`, the image or attachment
  line to paste into a note. `path` must resolve, symlinks followed, inside
  the working directory or `VALARIS_MCP_UPLOAD_ROOTS`. Directories, devices,
  pipes, hard-linked files and secret-looking paths are refused with no
  override; the denylist (`.env*`, `.envrc`, `.ssh`, `.aws`, `.git`, `.codex`,
  `.claude`, Backplane's app-data directories and any directory a
  `BACKPLANE_*_HOME`/`_DIR` or `VALARIS_*_HOME`/`_DIR` variable names, private
  keys, `credentials.json`,
  service-account keys, `*.tfvars`, `.mcp.json` and similar) matches
  regardless of letter case or Unicode form. The opened file must be the one
  that was checked. A content type the bytes contradict is refused. Repeating
  the same bytes, name and scope in one session returns the resource already
  made (`already_uploaded`). Signed URLs stay out of results, errors and
  every log record (signature redacted). It is in the default toolset; its
  reference tells agents to upload only files the user asked for.

### Changed

- `tools/list` is smaller: 95,919 B for the full live surface (was 109,995 B),
  so new tools no longer cost existing guidance. Tool and parameter
  descriptions now state the contract: what the tool does, its inputs and key
  constraints. Usage gotchas, return-field lists and examples moved to each
  tool's entry in the in-app MCP reference, in English, Spanish and
  Portuguese. A description ending in "See docs." has more there; read it with
  `read_documentation(slug="mcp-tool-catalog#tool-<name>")`. No tool, parameter
  or alias was renamed or removed.
- `workspace_slug`, and `name`, `description`, `title` or `tags` parameters
  whose description only repeated the name, carry no description on the wire.
  Explicit `"additionalProperties": true` is dropped from dict parameters; it
  is JSON Schema's default, so accepted input is unchanged.
- `get_project_context` has a 32,000-character budget for the whole reply.
  Over it, sections degrade in order (per-column status counts collapse to
  `_other`, then notes, activity, definition content, column detail, git
  repos and the column count, and last any long text or list is clipped)
  until the reply fits. Dropped repos and columns are counted in
  `_git_repos_truncated` and `_columns_truncated`. `_size_capped` lists the steps applied and `_hint` names the
  tool with the full data. Replies under the budget are unchanged. Platforms
  that include the status-count cap send at most 8 statuses per column plus
  `_other`, so most boards never reach the budget.
- `get_download_url` also returns `content_url`, the stable
  `/api/workspaces/{slug}/resources/{id}/content` path to embed in notes and
  links, and `expires_in`; `download_url` still expires, so its `_hint` says
  to fetch with it now and never store it. `create_resource` with `gcs_path`
  returns the same `content_url`, and the file's type and size now come from
  the stored object. Registering before the upload answers 422
  `object_not_uploaded`, with a `_hint` to PUT the file first and retry.
  Neither tool's result is recorded in invocation summaries.

### Fixed

- `update_note.anchor_heading` again says matching is trimmed as well as
  case-insensitive; 0.9.1 dropped that to fit the old byte budget.

### Upgrade notes

- `read_documentation` reads one subsection when the slug carries an anchor
  (`<slug>#<anchor>`). This needs a platform that includes the anchor
  support; an older one answers 404 for such a slug, and the whole section
  (`mcp-tool-catalog`) still reads as before.
- `content_url` needs a platform with durable media links. An older one
  returns no `content_url` from `get_download_url` (the tool adds none),
  serves no `/content` route for the one `create_resource` returns, and
  accepts `create_resource` before the upload.

## [0.9.1] - 2026-10-05

### Changed

- `create_note` and `update_note` receipts (every mode, and the deprecated
  `append_note`/`replace_note_section` aliases) no longer echo the note body.
  They keep every other field and add `content_chars`, the stored body's
  size, so a long note no longer floods the reply. Pass
  `return_content=True` to get the stored ProseMirror JSON back as before.

### Fixed

- String parameters keep JSON-looking text as text. A `str | None` param such
  as `update_note.content` or `update_card.description` was JSON-decoded
  before validation, so ProseMirror JSON (or `"null"`, `"true"`, a JSON list)
  was rejected with "Input should be a valid string". All 155 optional string
  params are fixed in one place; list and dict params still accept JSON text.
- Card responses carry `column_name` and `column_type` on every path (create,
  get, update, move, bulk, claim, participants, next assignment), not only
  from `search_cards`. The fix is in the backend; an older backend still
  returns null outside search.

## [0.9.0] - 2026-10-04

### Changed

- Every tool call is recorded as one private invocation outcome
  (`POST /api/me/mcp-invocations`) owned by the calling key, instead of a
  per-call `mcp_session` execution under the key's registered agent; those
  executions are no longer created. Outcomes are posted from a bounded
  background queue, so a tool response never waits on the backend.
  Endpoint-missing (404/405) or credential (401/403) rejections pause
  recording for five minutes; shutdown flushes the queue for up to two
  seconds. `get_server_info` reports the counts under `invocation_tracking`.
  A backend without this endpoint only loses the records, never a tool call.
- Outcomes carry an agent-neutral native context (`harness`, `native_call_id`,
  `client_name`, `client_version`, `server_instance_id`) taken from the MCP
  client's `clientInfo` and request `_meta`, so a backend can correlate each
  call with the coding agent's own id for it. While a tool runs, its backend
  requests carry `X-Backplane-Invocation-ID`.
- `create_agent` and `rotate_agent_key` outcomes no longer keep a result
  summary, which would contain the new raw API key.
- The deprecated aliases from 0.7.0 remain callable; their removal is
  postponed to 0.10.0. Alias descriptions, `_meta.deprecated` and
  `get_server_info` report the new version.

### Fixed

- Installs on Intel macOS again. `cryptography` 49+ publishes no x86_64 macOS
  wheel, so pip and uv tried a Rust source build there. That platform is now
  held on `cryptography>=48.0.1,<49` (universal2 wheels); every other platform
  requires `>=50.0.0`. 48.0.1's open advisories are in X.509 path validation
  and PKCS#7 decryption, which the server's dependencies do not call.

### Security

- `get_download_url` and `get_upload_url` outcomes keep no result summary: a
  signed URL is a bearer credential. Every recorded summary also redacts
  signed-URL query values (`X-Goog-Signature`, `X-Goog-Credential`,
  `Signature`, `sig`).

## [0.8.1] - 2026-09-30

### Added

- A default board from `VALARIS_DEFAULT_WORKSPACE_SLUG`,
  `VALARIS_DEFAULT_BOARD_ID` and `VALARIS_DEFAULT_BOARD_NAME` (set by a launcher that
  starts one server per project folder). Tools that require
  `workspace_slug`/`board_id` list them as optional with the default and fill
  a missing or null argument from it; an explicit argument always wins, and an
  optional `board_id` (workspace-scoped notes, resources, activity) is never
  filled. The handshake instructions gain a `DEFAULT BOARD` section and
  `get_server_info` reports `default_board` (null when unset). A workspace
  alone keeps `board_id` required. A workspace slug outside the platform's
  shape (lowercase letters, digits, inner hyphens), a board id that is not a
  UUID, or a board id without a workspace is ignored with one stderr line and
  the server still starts; the values are rendered as JSON literals, framed as
  data. With none of them set, the instructions and every tool schema are
  unchanged.

### Fixed

- `create_workspace` refuses a slug outside the platform's format
  (`^[a-z0-9]+(-[a-z0-9]+)*$`) before any request, so a malformed slug is
  never interpolated into the request path. A name with no derivable slug
  (e.g. only non-ASCII characters) is refused with a request for an explicit
  slug, instead of falling back to a shared `workspace` slug that could hand
  back an unrelated existing workspace.

## [0.8.0] - 2026-09-15

### Changed

- **Breaking:** `list_notes` returns `{notes, total, limit, offset, has_more,
  next_offset, _hint}` instead of a bare array and omits bodies by default.
  Read `notes`, follow `next_offset` with the same filters, and explicitly pass
  `summary_only=false` when raw bodies are needed. Defaults are 25 notes at
  offset zero; page sizes are 1–100. Title/body search (`q`), `pinned_only`,
  `kinds` and board-linked `card_id` compose before paging. `card_id` without
  `board_id` now fails. Pages are live, so restart if notes change. Upgrade the
  backend alongside MCP; the raw HTTP API's array shape is unchanged.

- Compatibility aliases remain callable in 0.8.0. Their planned removal moves
  from 0.8.0 to 0.9.0; use the canonical tools listed in the 0.7.0 migration table.

### Added

- Connection preset guidance pairs `get_server_info` with read-only native
  calls to check server configuration, board access and requested tools.
  A successful server check does not prove that a fixed-catalog client can
  call those tools; complete the native-tool check in the connected client.

### Fixed

- Explicit failure receipts now set the MCP protocol `isError=true` while
  preserving their content, so clients and tracking agree that the call failed.
- Loop stop/resume receipts report the backend's stored `disabled_reason`;
  repeated same-state calls no longer imply that a new reason was persisted.

- `bulk_create_cards` preserves `git_repo_slug` and other supported create
  fields. Unknown or non-board repository slugs reject the entire batch with
  422 before any cards are created; single-card fallback behavior is unchanged.
- Note and card mutation receipts identify raw ProseMirror content through
  `_content_format` / `_description_format` and `_hint`. Use
  `get_note(format="markdown")` or `get_card` for an editable read, or preserve
  the original markdown before making further edits.

- Toolset activation no longer equates notification delivery with client catalog
  refresh. Responses include an unverified client status and the exact server
  startup environment needed to preserve the selected toolsets across restarts,
  including idempotent calls. Documentation covers local stdio and remote HTTP
  recovery. Clients with fixed catalogs can select their native tools at startup;
  dynamic refresh and runner allowlist enforcement remain unchanged.

## [0.7.3] - 2026-09-05

### Fixed

- `MCP_TRANSPORT=streamable-http` starts. Since 0.1 the transport branch
  passed `host`/`port` to `FastMCP.run()`, which only accepts `transport`
  and `mount_path` on every supported SDK (1.12 through 1.29), so the server
  died with `TypeError: FastMCP.run() got an unexpected keyword argument
  'host'` before listening. `MCP_HOST` (default `0.0.0.0`) and `MCP_PORT`
  (default `8001`) are now applied through `mcp.settings` before `run()`,
  which is where the SDK's uvicorn config reads them. stdio is unchanged.
  Transport selection is covered by unit tests and a live HTTP smoke that
  completes `initialize`, `tools/list` and one tool call against the
  started server (audit 2026-09-04, T03).

## [0.7.2] - 2026-09-04

### Fixed

- The execution tracker now unwraps the tool result FastMCP hands it after
  conversion (a `list[TextContent]`, an `(unstructured, structured)` tuple,
  or a `CallToolResult`) before classifying it: the text of the content
  blocks, newline-joined, is what gets parsed for the error payload, card
  ids and the `result_summary`. Since FastMCP's `convert_result` path the
  tracker only understood `str`, so every execution row was recorded
  `completed` with an empty `cards_affected` and a `result_summary` that was
  a `TextContent` repr, and tool bodies returning the error JSON were
  recorded as successes.
- A tool call that raises (for example a hand denial `PermissionError`
  carrying the `tool_not_allowed` payload) is recorded `failed`, with the
  exception text as `error_message` and the payload as `result_summary`.
  Before, it was recorded with no result and classified `completed`.
- `install_tracking` installs once per tool manager and resolves the calling
  session's tracker per request (the same shape as `install_hand`). It used
  to install one wrapper per lifespan; under streamable-http the lifespan
  runs once per HTTP session, so N sessions stacked N tracker layers on the
  shared tool manager. stdio runs one lifespan per process and was
  unaffected.

## [0.7.1] - 2026-09-04

### Added

- `enable_toolsets(toolset_ids)` (category `server-info`, so it is in the
  default interactive hand and on every explicit hand) widens the running
  session's hand: the ids are the values `VALARIS_MCP_TOOLSETS` accepts
  (`all`, `default`, or any group/category id from
  `get_server_info.toolsets.available`). Widen-only, idempotent, per-process,
  never persisted. The runner allowlist (`VALARIS_MCP_ALLOWLIST`) stays a
  ceiling: the widened set is re-intersected with it, and under a runner
  launch that sets only the allowlist (toolset layer already `all`) the call
  is a no-op.
- After a widening that adds tools the server sends
  `notifications/tools/list_changed`; the handshake now advertises
  `tools.listChanged: true` (false before 0.7.1). `VALARIS_MCP_TOOLSETS`
  still picks the initial hand and is the fallback for clients that ignore
  list-changed notifications.
- `get_server_info` reports the widened state (`toolsets.loaded`,
  `enabled_tools`, `listing_bytes`) and its `toolsets.hint` names
  `enable_toolsets`.

### Upgrade note

Nothing to change: interactive sessions can now widen the hand without a
restart; runner grants are unaffected.

## [0.7.0] - 2026-09-04

MCP #4 — consolidate near-duplicate tools. Every retired or renamed tool
stays registered as a **deprecated alias** until 0.8.0: it answers as before,
logs one warning per call, stamps its result with `_deprecated`, is listed on
the wire with `_meta.deprecated` (`replacement`, `removed_in`) and a
`DEPRECATED` description, and belongs to no toolset — so only `all` (or a
runner allowlist that still names it) lists it. `get_server_info` reports
the live surface under `tools`/`tool_count`, the aliases under
`deprecated_aliases` (+ `deprecated_removed_in`), and the granted ones under
`allowlist_deprecated`; the runner's loop pre-flight and `backplane-runner
-doctor` warn when a stored grant names one.

### Upgrade note — retired tools and their replacements

| retired (alias until 0.8.0) | use instead |
|---|---|
| `claim_card` | `next_assignment` (runners); `move_card` into the `active`-typed column + `add_card_participant(role="hero")` (interactive) |
| `append_note` | `update_note(mode="append", content=…)` |
| `replace_note_section` | `update_note(mode="section", anchor_heading=…, content=…)` |
| `get_workspace_velocity` | `get_workspace_metrics(view="velocity")` (same `velocity` + `quality` keys) |
| `get_workspace_cost` | `get_workspace_metrics(view="cost")` (the old body under a `cost` key) |
| `hard_delete_agent` | `update_agent(agent_id, hard_delete=true)` (the flag is the confirmation; no other field) |
| `delete_webhook` | `update_webhook(workspace_slug, webhook_id, delete=true)` (no other field) |
| `get_board_loop_binding` | `get_board_loop_binding_raw` (same params and body; the raw view behind `get_board_loop`) |
| `list_skill_bindings` | `list_skill_bindings_raw` (same params and body; the raw rows behind `list_skills(board_id)`) |
| `get_loop_template_profile` | `get_loop_template(ref, view="profile")` |
| `preview_loop_template` | `get_loop_template(ref, view="preview", slot_values=…, board_id=…, include_prompts=…)` |
| `check_loop_template_fit` | `get_loop_template(ref, view="fit", board_id=…)` |
| `lint_loop_template` | `get_loop_template(ref, view="lint")` |
| `remove_card_participants_by_role` | `remove_card_participant(card_id, pipeline_role=…)` (instead of `user_id`) |

### Changed

- `update_note` gains `mode` (`replace` default, `append`, `section`) and
  `anchor_heading`; title/pinned/card_id apply in every mode, before the body
  operation. Its `idempotentHint` is now false (append is additive).

- `get_workspace_metrics(view="all"|"velocity"|"cost")` is the one
  workspace-wide delivery + spend read (velocity, quality, cost). It replaces
  the velocity/cost pair in the interactive default hand.

- `update_agent(hard_delete=true)` and `update_webhook(delete=true)` carry
  the permanent deletes; both tools now advertise `destructiveHint: true`.

- The raw views carry an explicit suffix: `get_board_loop_binding_raw`
  (vs `get_board_loop`, the effective config) and `list_skill_bindings_raw`
  (vs `list_skills(board_id)`, the effective set); each description opens by
  saying so.

- `get_loop_template(view="full"|"profile"|"preview"|"fit"|"lint")` is the
  one loop-template read; the folded aliases' `template_ref` is `ref` here.

- `remove_card_participant` takes exactly one selector: `user_id` (one
  person) or `pipeline_role` (every holder of a stage role); it now
  advertises `idempotentHint: true`. The default pipeline's rework step and
  the runner's `mcp_call` dispatch use the folded form (the old name still
  dispatches).

### Removed from the live surface

- `claim_card`: the legacy human/admin claim path. Runners pick up work via
  `next_assignment`; interactive sessions claim by `move_card` +
  `add_card_participant`. No shipped template granted it.
- `append_note`, `replace_note_section`: folded into `update_note(mode=…)`.
  The documentator and secretary system templates now grant `update_note`
  (documentator v3, secretary v2).
- `get_workspace_velocity`, `get_workspace_cost`: folded into
  `get_workspace_metrics`. The secretary system template (v3) grants it.
- `hard_delete_agent`, `delete_webhook`: folded into the flags above.
- `get_board_loop_binding`, `list_skill_bindings`: renamed with the `_raw`
  suffix.
- `get_loop_template_profile`, `preview_loop_template`,
  `check_loop_template_fit`, `lint_loop_template`: folded into
  `get_loop_template(view=…)`.
- `remove_card_participants_by_role`: folded into
  `remove_card_participant(pipeline_role=…)`.

## [0.6.0] - 2026-09-03

The MCP #1 items (tool annotations and titles, per-parameter descriptions,
the wire budget, the `server-surface.json` fixture) landed on 2026-09-02;
toolsets and the release itself on 2026-09-03.

### Breaking

- An unchanged config now loads the interactive default hand instead of the
  full tool surface. With `VALARIS_MCP_TOOLSETS` unset the server lists the
  start here, work management and knowledge & content groups minus
  workspace-admin, destructive and claim verbs, plus a few read-only helpers.
  To keep the full surface, add one line to the server env:
  `"VALARIS_MCP_TOOLSETS": "all"`. Runner launches are unaffected: a present
  `VALARIS_MCP_ALLOWLIST` with no toolsets env loads every toolset (the
  allowlist is the hand), and new runner binaries pin `all` explicitly.

### Added

- `VALARIS_MCP_TOOLSETS`: toolsets select which slice of the tool surface a
  session lists. Unset loads the interactive default hand (see Breaking);
  `all` loads every tool; a comma list of group/category ids (with `default`
  as an alias, repeats collapsed) composes a custom hand. Every explicit hand
  also carries the `server-info` category (`get_server_info`, `whoami`), so
  discovery and identity are always listable. An unknown id exits with status 2 and one stderr line before the
  transport starts. Toolsets compose with `VALARIS_MCP_ALLOWLIST` by
  intersection, so a runner stage grant is never narrowed twice.
- `get_server_info.toolsets`: what is loaded, `resolved_tool_count` (the
  toolset hand before the allowlist intersection), the default ids, every
  available toolset with its tool count, and a hint on how to widen the
  hand. `enabled_tools` and `listing_bytes` describe the composed hand;
  allowlist entries clipped by the loaded toolsets are reported under
  `allowlist_outside_toolsets`. A denied call under a toolset filter names
  the active toolsets in its `tool_not_allowed` payload.
- Listing filter: the allowlist now filters `tools/list` as well as gating
  `tools/call`, so a session is only told about the tools it can call.
- MCP tool annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`)
  and titles on every tool, from one catalog table (`catalog.TOOL_META`).
- Per-parameter descriptions: each tool's `Args:` block is moved into its
  input schema, and structured output is switched off.
- A wire budget for `tools/list` (listing bytes and per-description cap)
  guarded by tests, plus the `server-surface.json` fixture exported for the
  in-app MCP reference (`scripts/export-tool-catalog.py`).

## [0.5.0] - 2026-08-27

- Release with the `relax_done_merge_gate` parameter on `set_board_loop` (the
  done-gate auto-relax on human self-merge saves); 0.4.0 was never published,
  so its changes ship here.
