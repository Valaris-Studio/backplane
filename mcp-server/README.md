# Backplane MCP Server

An [MCP](https://modelcontextprotocol.io) server that exposes the
[Backplane](https://github.com/Valaris-Studio/backplane) platform to AI agents.
The live catalog spans workspaces, boards, cards, executions, approvals, notes,
resources, and pipeline configuration, plus role-specific prompts and resources.
Use `get_server_info` or the in-app MCP reference for the catalog served by the
version you are running instead of relying on a frozen tool count.

Point any MCP-capable client (Claude Code, Claude Desktop, or your own agent) at
a Backplane instance and it can read board state, claim and move cards, log
executions, and request approvals.

## Install

```bash
uvx backplane-mcp
```

The command above runs the released package. An unpublished candidate must be
validated from its reviewed source checkout or wheel, not inferred from a
released package install. When the candidate commit is accessible, pin it exactly:

```bash
uvx --from "git+https://github.com/Valaris-Studio/backplane.git@<commit>#subdirectory=mcp-server" backplane-mcp
```

## Configure

Choose the startup toolsets for your connection:

- Everyday project work → `default`, the compact interactive catalog.
- Loops and runners → `default,autonomous-operations` for an interactive human connection to prepare and manage loops.
- Everything → `all`, an explicit opt-in to a larger catalog that may exceed client tool limits.

Preserve custom toolset compositions and existing credentials. Actual autonomous
runner launches remain `all` intersected with their authorized allowlist; the
interactive loops preset does not replace runner execution configuration.

A local stdio MCP process can use a remote Backplane API through
`VALARIS_API_URL`. Client environment cannot configure a remote MCP HTTP service:
its operator must set the actual service startup environment and restart it.

Add the local stdio configuration to your client's MCP config (for example,
Claude Code's project `.mcp.json` or `claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "valaris": {
      "command": "uvx",
      "args": ["backplane-mcp"],
      "env": {
        "VALARIS_API_URL": "https://your-backplane-host",
        "VALARIS_API_KEY": "vlr_...",
        "VALARIS_MCP_TOOLSETS": "default"
      }
    }
  }
}
```

| Variable | Required | Purpose |
|---|---|---|
| `VALARIS_API_URL` | yes | Base URL of your Backplane backend |
| `VALARIS_API_KEY` | yes | Platform API key (`vlr_…`). Create one in the UI from your account menu (API Keys), or `POST /api/me/api-keys`. |
| `VALARIS_AGENT_EMAIL` | no | development fallback identity when neither a bearer API key nor an authenticated proxy supplies identity. It is ignored when `VALARIS_API_KEY` is used. |
| `VALARIS_MCP_TOOLSETS` | no | Which slice of the tool surface this session lists at startup. Unset loads the default interactive hand (or every tool when `VALARIS_MCP_ALLOWLIST` is set, the runner shape); `all` loads every tool; a comma list of group/category ids (with `default` as an alias, e.g. `default,autonomous-operations`) composes a custom hand. An unknown id fails startup. A running session widens its hand with the `enable_toolsets` tool (same ids). |
| `VALARIS_MCP_UPLOAD_ROOTS` | no | Directories (`os.pathsep`-separated) that `upload_resource(path=…)` may read from, replacing the default: the server's working directory. The filesystem root never counts, and secret-looking paths are refused regardless. |

### Upgrading from 0.5.0

0.6.0 lists the interactive default hand instead of every tool. To keep the
full surface an existing config had, add one line to the server env:

```json
"VALARIS_MCP_TOOLSETS": "all"
```

Runner launches need nothing: a present `VALARIS_MCP_ALLOWLIST` with no
toolsets env loads every toolset, and new runner binaries pin `all`.

For an autonomous runner, or whenever you want the full surface, add
`VALARIS_MCP_TOOLSETS`:

```json
{
  "mcpServers": {
    "valaris": {
      "command": "uvx",
      "args": ["backplane-mcp"],
      "env": {
        "VALARIS_API_URL": "https://your-backplane-host",
        "VALARIS_API_KEY": "vlr_...",
        "VALARIS_MCP_TOOLSETS": "all"
      }
    }
  }
}
```

The default hand covers project context, search, boards, cards, notes and
the other knowledge tools, plus a few helpers from other groups (linked git
repos, the board's skills and `save_skill`, velocity and cost), leaving workspace-admin and
destructive verbs, the collaboration setup tools and the rest of the
autonomous-operations tools opt-in. The env var picks the initial hand only.
Every hand, including the default one, also carries the `server-info` category:
`get_server_info`, `whoami` and `enable_toolsets`. Call `get_server_info` and
read its `toolsets` key to see what is loaded and which toolset ids exist; call
`enable_toolsets(toolset_ids)` with any of those ids (`all`, `default`, or a
group/category id) to widen the server session. Clients that refresh their catalog can use the added tools without restarting. Widening is
widen-only, idempotent and per-MCP-session, and after one that adds tools the
server sends `notifications/tools/list_changed` (the handshake advertises
`tools.listChanged: true`). This is a refresh request, not proof that the client
exposed the new tools to its agent. `list_changed_sent=true` and
`get_server_info.enabled_tools` describe server state only;
`client_catalog_status` remains `unverified`.

### When enabled tools are still missing

Some clients retain their initial tool catalog. Repeating `enable_toolsets`
cannot force them to refresh, and agents may have no way to call `tools/list`.
Use the exact returned `restart_env` to preserve every enabled group, including
custom toolsets. Keep the existing credentials and allowlist unchanged
(`VALARIS_MCP_ALLOWLIST`). A narrower preset must not overwrite that selection.

For a fresh interactive loops connection, this remote MCP service environment
is an example; recovery uses the returned selection instead:

```env
MCP_TRANSPORT=streamable-http
MCP_HOST=0.0.0.0
VALARIS_MCP_TOOLSETS=default,autonomous-operations
```

The operator applies these values at the actual MCP service startup, retaining
the existing API/authentication configuration. Use your deployment's service
restart mechanism.

> **The HTTP transport has no authentication of its own.** Anyone who can reach it
> can invoke tools with the authority of the server's `VALARIS_API_KEY`. Run it
> behind an authenticating reverse proxy or on a trusted private network.
> `MCP_HOST=0.0.0.0` binds all interfaces; it does not restrict access.

1. For **local stdio**, apply the exact returned `restart_env` to the MCP
   server launch configuration and retain stdio transport. For **remote HTTP**,
   the operator applies that recovery selection to the remote service startup
   environment; client-side environment does not configure a remote server.
2. Restart the MCP server/connection so it reads that configuration, then
   start a new agent session to load its initial catalog. Restarting with the
   old environment loses the widening; a new chat alone may reuse the old
   server or cached catalog.
3. Verify successful native tool calls using the current client schema.
   Authentication or API-key activity does not verify the selected tools;
   `get_server_info` alone does not verify client discovery.

For every preset, call `whoami()` and resolve an authorized workspace from
established context. If unresolved, call `list_workspaces()` and use a returned
slug. If the choice is ambiguous, ask the user to confirm. If no authorized
workspace exists, report that limitation and stop workspace checks. Never invent
a slug.

**Everyday project work (`default`):** call `list_boards`, then
`get_project_context` with an existing returned board ID. Replace the example
placeholders with those authorized values. If no boards exist, report the
successful empty list and skip the project-context call.

```python
list_boards(workspace_slug="your-workspace")
get_project_context(workspace_slug="your-workspace", board_id="existing-returned-board-id")
```

**Loops and runners:** use the following checks for the interactive loops
preset. **Everything** combines the everyday and loops checks as representative
read checks; they do not verify every tool. Do not expect the default preset to
expose all loop tools. `list_agents` takes no `workspace_slug` and lists agents
visible to your credentials; use the authorized workspace for the other calls.

```python
list_loop_templates(workspace_slug="your-workspace")
list_agents()
list_executions(workspace_slug="your-workspace", limit=1)
```

Empty successful lists count as callable. Inspect `propose_skill` presence
without invoking it. Do not register runners, bind/start loops, propose skills,
or mutate boards to test setup.

- Missing native tool: compare the client catalog with `get_server_info`, startup
  toolsets, the running server version and `VALARIS_MCP_ALLOWLIST`. Keep that
  authorization ceiling; only an authorized operator can change a grant.
- HTTP 401: check or replace the API key. HTTP 403: confirm workspace membership
  and permissions with the operator; wider toolsets do not grant access.
- Network failure: check the API origin, connectivity and protected remote
  endpoint. Process-start failure: check `uvx` and host config syntax.
- Version/schema mismatch: use a compatible reviewed server artifact, restart,
  and repeat these read-only native checks.

The recovery environment is returned even on an idempotent repeat. Keep the
existing API credentials and allowlist unchanged. To avoid refresh dependence
from the outset, select **Everything** in the connection wizard or configure
`VALARIS_MCP_TOOLSETS=all`. That larger catalog may exceed some clients' tool
limits; selecting only the required groups keeps the initial catalog smaller.
 `VALARIS_MCP_ALLOWLIST`
stays a ceiling the tool never lifts: `resolved_tool_count` in
`get_server_info` is the size of the loaded toolsets before the allowlist
intersection; `enabled_tools` is the hand after it.

> The server name `valaris` is a stable, permanent namespace — agent tool names
> are `mcp__valaris__*`. It is intentionally not renamed alongside product
> branding, because renaming it would break every existing agent config. The
> `valaris-mcp` console script remains as an alias of `backplane-mcp`.

## Upgrading

### Upgrading from 0.10.4

0.10.5 tells your agent when your Backplane recommends a newer
`backplane-mcp`. The server sends its version with every API request
(`X-Backplane-MCP-Version`) and, once per session, adds a
`[Backplane MCP update]` block to one tool result when an update is
recommended; `get_server_info` reports the same in `update` at any time.
Nothing updates by itself: set the recommended version in the MCP client
configuration that launches the server (with `uvx`, args
`["backplane-mcp==<version>"]`), then restart the MCP server/connection and
start a new agent session. Runner launches (`VALARIS_MCP_ALLOWLIST` set) never
get the notice, and a server started with `MCP_TRANSPORT=streamable-http` does
not check.

`get_server_info` also reports `process_started_at` and `toolsets.startup`,
the `VALARIS_MCP_TOOLSETS` value this process received. If it shows fewer
toolsets than your configuration file asks for, the server was launched from
another definition with the same server name (for example a Claude Code
local-scope entry; `claude mcp get <name>` shows the one in use) or started
before the edit.

Once 0.10.5 is on PyPI, install `backplane-mcp==0.10.5` and restart the
personal connection.
Deprecated alias removal remains postponed to 0.11.0.

### Upgrading from 0.10.3

0.10.4 adds four decision sections to
`get_my_resolution_center`, including sent requests and history. It also
supports naming outgoing webhooks and selecting generic, Slack or Teams
payloads. Use a backend with those features enabled. Webhook calls record the
tool name and outcome while omitting argument, result and error summaries.

On a backend serving `POST /api/workspaces/{slug}/boards/{board_id}/decision-requests`,
`request_decision` asks a workspace member to decide on a card or note and
`get_decision_request` reads the outcome, as described in
[Asking a person to decide](#asking-a-person-to-decide). The responder answers
in the Backplane web app. `delete_resource` left the default hand to make
room: add the `resources` toolset (for example
`VALARIS_MCP_TOOLSETS=default,resources`) or call
`enable_toolsets(toolset_ids=["resources"])` if your sessions use it.
`get_decision_request` is in the `activity` toolset, outside the default hand;
enable that toolset the same way to read a request by id.

Install `backplane-mcp==0.10.4` and restart the personal connection.
Deprecated alias removal remains postponed to 0.11.0.

### Upgrading from 0.10.2

Install `backplane-mcp==0.10.3` and restart the personal connection. On a backend serving `/api/me/resolution-center`, ask “What am I tracking?” or select a specific ask in a delivered mention and say “Keep tracking this.” Your watch is visible only to you. The center also shows pending approvals you can decide. Hosted OAuth connections have a separate grant-scoped catalog. Deprecated alias removal remains postponed to 0.11.0.

### Upgrading from 0.10.1

Install `backplane-mcp==0.10.2` and restart the personal connection. On a backend serving `/api/me/briefing`, ask your agent what changed and where you were mentioned during a specific time window. The briefing also includes shared approvals you can decide now. Deprecated alias removal remains postponed to 0.11.0.

### Upgrading from 0.10.0

0.10.1 changes what `propose_skill` does in a person's session. Proposals are
for runners, and the platform refuses one from a person's key with
`use_save_skill`. The server now sends the same files through `save_skill`
instead of failing, and the result's `_hint` says so. With `base_version`,
files the call does not send are kept, as in `save_skill`. Any other refusal
passes through unchanged. The server instructions and the `implement`, `ship`
and `improve_skill` prompts say that people's sessions use `save_skill` and
`propose_skill` is for runners.

Saving a person's proposal needs a platform release that refuses it with
`use_save_skill`; on an older platform the old refusal passes through
unchanged. Install `backplane-mcp==0.10.1`, then restart the MCP
server/connection so the client reloads its instructions and prompts. No tool
or parameter changes. Preserve credentials, toolsets and allowlists. Removal
of the deprecated aliases remains postponed to 0.11.0.

### Upgrading from 0.9.5

0.10.0 lets agents author skills. `save_skill` creates a skill or saves a new
version of one: a person or interactive agent with skill rights publishes
directly, and a runner's save waits for approval by a workspace member with
skill rights. `restore_skill` republishes an earlier version. `get_skill` adds
`history` and `diff_from`, and the `skill_from_thread` and `improve_skill`
prompts walk an agent through writing one. `import_skill` brings a skill in
from a public GitHub repository as an unpublished draft; without `path` it
only lists the skills found there.

`save_skill` is in the default hand. `restore_skill` and `import_skill` sit in
the `skills` toolset, outside it: call `enable_toolsets(toolset_ids=["skills"])`
or start the server with `VALARIS_MCP_TOOLSETS=default,skills`. To make room,
`get_card_verdict`, `get_upload_url`, `reorder_columns` and `create_workspace`
left the default hand: call `enable_toolsets` with `card-dependencies`,
`resources`, `columns` or `workspaces` to use them. `propose_skill` now takes
`reason` and `base_version` and no longer takes `name` and `description`.

Upgrade the backend first: `save_skill` needs its `/skills/{slug}/save` route.
Install `backplane-mcp==0.10.0`, then restart the MCP server/connection so the
client reloads its tool schema and instructions. Preserve credentials, toolsets
and allowlists. Removal of the deprecated aliases is postponed to 0.11.0.

### Upgrading from 0.9.4

0.9.5 adds labelled context without requiring captured sessions. At claim time,
call `get_card(include_context=True)` for the `bootstrap` snapshot and its
version 0 inclusion/omission manifest. Board briefings also include pinned-note
bodies when they fit the existing 32,000-character budget. Agent credentials
cannot pin, unpin or edit pinned notes.

Upgrade the backend first: it must support card snapshots through
`include_context` and atomic note edits through `/notes/{note_id}/edit`.
Installing this package does not update a self-hosted backend. An older backend
may ignore the context parameter, so confirm the returned card contains
`context.purpose="bootstrap"` and `context.manifest.schema_version=0` before
relying on the snapshot. Unsupported note edits fail without split-write fallback.

Install `backplane-mcp==0.9.5`, then restart the MCP server/connection so the
client reloads its tool schema and instructions. Preserve credentials, toolsets
and allowlists. Existing deprecated aliases remain available until 0.10.0.
This release does not change the runner's generated MCP version pin.

### Upgrading from 0.9.3

0.9.4 requires MCP SDK `>=1.30.0,<2`, fixing unbounded stateful Streamable HTTP
session retention ([CVE-2026-59951](https://github.com/modelcontextprotocol/python-sdk/security/advisories/GHSA-84m7-p3x7-pcfv)).
Idle sessions expire after 30 minutes with no request or stream in flight;
clients must initialize again after a `404`. New sessions receive `503` when
the 10,000-session capacity is reached. Stdio is outside this advisory.

Upgrade the installed package to `backplane-mcp==0.9.4`, then restart the MCP
server/connection. Keep credentials, toolsets and allowlists. If you run
`mcp-server/run.sh` from an older platform source archive, switch to the 0.9.4
package or the `mcp-server-v0.9.4` source release: existing platform archives,
including `platform-v0.1.4-preview.2`, retain their original MCP lockfiles.
The platform, runner and Companion do not need replacement for this MCP fix.

### Upgrading from 0.9.2

0.9.3 adds optional `client_request_id` and `excerpt_source` parameters to
`create_note` for deliberately reviewed session excerpts. Supply `board_id`,
the reviewed `content`, a UUID retry key and source item IDs/digests. Retry an
uncertain save with the same key, content and destination. The backend owns
source, destination and freshness checks; publishing the note does not share
the raw session.

Upgrade the backend before using this capability: it needs the board-scoped
`/notes/from-excerpt` endpoint. An older backend returns an error without a
fallback to ordinary note creation. Calls without the excerpt parameters remain
unchanged. Keep credentials, custom toolsets and allowlists; restart the MCP
server/connection to load the new tool schema.

### Upgrading from 0.8.x

No configuration changes. What behaves differently:

- Tool calls are recorded as private invocation records
  (`POST /api/me/mcp-invocations`, see
  [Invocation records](#invocation-records)) instead of
  one `mcp_session` execution per call. With a registered agent's key, 0.8.x
  added those rows to the agent's executions; 0.9.0 adds none. Executions the
  runner logs itself (`log_execution_start`, `log_execution_update`) are
  unchanged.
- Recording needs a backend that provides this endpoint. Against one that
  does not, the endpoint answers 404: recording pauses for five minutes at
  a time with one log line, and every tool keeps working. `get_server_info`
  shows the counts under `invocation_tracking`.
- `create_agent`, `rotate_agent_key`, `get_download_url` and `get_upload_url`
  outcomes keep no result summary, and signed-URL query values are redacted
  from every summary. `upload_resource` keeps its signed upload URL out of
  its result and error messages, so its summary stays.
- The deprecated aliases from 0.7.0 still work; their removal is
  postponed to 0.10.0. Migrate to the canonical tools before that release.
- From 0.9.2, tool descriptions carry the contract only. A description ending
  in "See docs." has gotchas and examples in the tool's reference entry:
  `read_documentation(slug="mcp-tool-catalog#tool-<name>")`. Anchored slugs
  need a platform with anchored documentation reads; older ones answer 404.

### Upgrading from 0.7.3

**Breaking:** 0.8.0 changes `list_notes` from a bare array to a paged object:
`{notes, total, limit, offset, has_more, next_offset, _hint}`. Read its `notes`
field and repeat the call using `offset=next_offset` and the same filters until
`has_more` is false. The default page contains up to 25 summaries; set
`summary_only=false` explicitly for raw bodies, or use `get_note(format="markdown")`
for editable content. Restart pagination if notes change during traversal.

The deprecated aliases from 0.7.0 remain callable; their planned removal is
postponed to 0.10.0. Migrate to the canonical tools before that release.

Upgrade the backend alongside the MCP package: paging and bulk repository
validation require the matching backend support. The raw HTTP notes API keeps
its array response. Bulk card creation now preserves supplied repository and
other supported metadata; an unknown or non-board repository slug rejects the
whole batch before any insertion. Mutation receipts label raw ProseMirror;
read Markdown before editing, or retain your original Markdown input.

Clients must treat protocol `isError=true` as a failed call even when the
preserved receipt contains structured content. Read that receipt for the error
details before deciding whether to retry. Loop stop/resume responses report the
stored `disabled_reason`; a repeated same-state request may retain the prior
reason rather than persisting the newly supplied one.

For clients with fixed tool catalogs, apply the startup toolset selection to
the actual MCP server, restart the connection, and start a fresh agent session.
Use `get_server_info` and then the native-tool checks above to confirm both
server readiness and client availability. A successful server check or toolset
notification alone does not prove that the client can call the tools. Remote
HTTP startup settings belong to the service operator; preserve credentials and
runner allowlists during the upgrade.

### Upgrading from 0.7.2

0.7.3 changes nothing in configs or tool signatures. It makes
`MCP_TRANSPORT=streamable-http` actually start: `MCP_HOST` / `MCP_PORT` are
now applied through the SDK's settings, where earlier releases crashed at
startup with a `TypeError` before listening. stdio is unchanged.

### Upgrading from 0.7.1

0.7.2 changes nothing in configs or tool signatures. It fixes execution
tracking: rows now carry the real status, `cards_affected` and result
summary (error payloads and raised calls are recorded `failed`), and
streamable-http sessions no longer stack tracker wrappers.

### Upgrading from 0.7.0

0.7.1 changes nothing in existing configs. It adds `enable_toolsets`, so an
interactive session can widen its server hand at runtime. Clients that do not
refresh still require the startup configuration and restart procedure above;
runner grants are unaffected.

Retired or renamed tools stay callable for one minor version as deprecated
aliases: `get_server_info` lists them under `deprecated_aliases` with their
replacement and `deprecated_removed_in`, and `allowlist_deprecated` names the
ones a `VALARIS_MCP_ALLOWLIST` still grants. The CHANGELOG carries the
rename → replacement table for each release.

## Getting started as an agent

Start with `get_project_context` — one call returns the board definition, a board
summary, notes, git repos, and recent activity. Then use the prompt matching your
role (`init_project`, `standup`, `plan_work`, `pickup`, …).

Autonomous runners must claim work through `next_assignment`, never by searching
and claiming manually: the backend scheduler applies every role-aware filter and
atomically reserves one card with its bundled context. Interactive agents and
humans claim by moving the card into the column resolved by `column_type` and
adding themselves as a participant.

## Asking a person to decide

Tell your agent, for example:

> Ask Sebastián to review this card and decide whether we continue.

The agent identifies the card (or note) and the person, then sends the request
in one call. Nobody confirms it in the web app first:

```text
request_decision(workspace_slug="acme", board_id="<board UUID>", source_type="card", source_id="<card UUID>", responder="Sebastián", question="Review this proposal and decide whether we continue.", client_request_id="<a UUID generated once for this request>")
```

It gets back the request `id`, a `url` that opens it in the Resolution center,
and `delivery`: `sent`, or `already_sent` when the same request had already
been sent.
Pass `board_id` for a card or a board note; leave it out only for a note that
belongs to the workspace.

- **Sender.** The request is sent as you. Backplane records that an agent sent
  it and through which API key or connection, and the person asked sees both:
  their Resolution center shows the request as asked by your agent, with the
  name of that key or connection. Your own agent may ask you.
- **Who answers.** Only the named responder, signed in to the Backplane web
  app. No MCP tool answers, declines or closes a decision request, and sending
  one approves or runs nothing. `request_approval` is a different tool: an
  agent asks for approval before a high-impact action.
- **Naming the responder.** Use a member's user id, email or name. A name
  matches regardless of case and accents, and every word you give must be a
  word of their name. When several members match, nothing is sent: the error
  (`decision_responder_ambiguous`) lists the candidates, and the agent asks you
  which one before calling again with that `user_id` or email.
- **Retries.** With a personal API key, the same open question to the same
  person about the same source is never sent twice, and `client_request_id`
  is optional. Send it (a UUID generated once per request) to keep a retry
  from asking again after the request was answered: without it, a retry after
  the answer sends a new request. A remote connection always sends
  `client_request_id`, so its retry returns the same request with no second
  notification.
- **The outcome.** `get_my_resolution_center` lists your open requests under
  `sent_questions` and closed ones under `question_history`, with the answer
  and `outcome`: `answered` or `declined` by the responder, or `resolved` when
  you closed your own request.
  `get_decision_request` reads one request by id; it is in the `activity`
  toolset, outside the default hand, so call
  `enable_toolsets(toolset_ids=["activity"])` first.

Viewers and runner keys cannot send decision requests. A remote connection
(HTTPS with OAuth) offers `request_decision` and `get_decision_request` only
when the person allowed its `decisions:request` permission in Backplane, under
their connected agents, and it reaches only cards, and notes on cards, of the
boards that connection was given.

## Development

```bash
pip install -e ".[dev]"
pytest
ruff check src/
```

A drift guard in the platform's backend test suite asserts this server's tool
catalog stays in sync with the frontend's documentation catalog, so adding a tool
requires updating both.

## License

AGPL-3.0-or-later — see [LICENSE](LICENSE). The MCP **tool and prompt schemas**
(names, descriptions, input/output JSON Schemas) are additionally available under
Apache-2.0 so integrations can implement against them freely; see
[LICENSES.md](../LICENSES.md) in the repository root.

## Note browsing and editing after upgrading

`list_notes` now returns a bounded object instead of a bare array:
`{notes, total, limit, offset, has_more, next_offset, _hint}`. Update clients to
read `notes` and follow `next_offset` with identical filters until `has_more`
is false. The default is `summary_only=true`, `limit=25`, `offset=0`; `limit`
is 1–100 and offsets must be nonnegative. Set `summary_only=false` explicitly
if a bounded page needs raw bodies. Upgrade the backend too: missing pagination
metadata fails explicitly. The raw HTTP API retains its legacy array response.

`q` searches title and plain-text body by case-insensitive substring;
`pinned_only` restricts to pinned notes, and `kinds` matches any supplied kind.
These filters combine with `card_id` before paging; `card_id` requires
`board_id`. Without `board_id`, only workspace-level notes are listed. Pages
are a live view: restart at offset zero when notes change during traversal.

Mutation receipts may contain raw ProseMirror JSON. `_content_format` or
`_description_format` and `_hint` identify that representation; they do not
make the receipt editable markdown. Before replacing content, call
`get_note(format="markdown")` or `get_card`, or retain the original markdown
used to create it. This does not add a format selector to mutation tools.

Note write receipts (`create_note`, `update_note` in every mode) omit the body
by default and report its stored size as `content_chars`; pass
`return_content=True` to get the stored ProseMirror JSON back.

`bulk_create_cards` preserves each card's `git_repo_slug` and other supported
create fields. An unknown slug or a repository not attached to the target
board rejects the whole batch with 422, without creating cards. The historical
single-card `create_card` fallback is unchanged. Bulk creation is still not
idempotent: retrying a successful batch creates duplicates.

## Invocation records

Every tool call is recorded as one private invocation outcome
(`POST /api/me/mcp-invocations`) owned by the authenticated key, except the
personal Resolution center tools (watches and decision requests), which leave
no record that could show their content beyond the people involved. Recording
never delays the tool response: the outcome is queued in process and posted by
a background task, at most twice, within a short deadline. The queue is
bounded; when it is full, the backend rejects the endpoint (404/405) or the
credential (401/403), the outcome is dropped and counted instead, and a 401/403
or 404/405 pauses posting for five minutes with a single log line. On shutdown
the queue is flushed for up to two seconds. `get_server_info` reports the
counts under `invocation_tracking`; nothing is retried durably.

While a tool runs, every backend request it makes carries
`X-Backplane-Invocation-ID`, so a backend that records invocations can
attribute those requests to the call.

Each outcome also carries an agent-neutral native context, so a backend can
correlate each MCP call with the coding agent's own record of it:

| Field | Source |
|---|---|
| `client_name`, `client_version` | MCP `initialize` `clientInfo` |
| `harness` | `claude-code` → `claude_code`; `codex-mcp-client` → `codex_cli`; anything else → null |
| `native_call_id` | request `_meta`: Claude Code `claudecode/toolUseId`, Codex `callId` |
| `server_instance_id` | a UUID generated once per server process |

`native_call_id` is the id the agent's own hooks and telemetry use for the same
tool call (Claude's `tool_use_id`, Codex's `call_id`; the OpenTelemetry GenAI
`gen_ai.tool.call.id`). Every Codex host initializes MCP
servers as `codex-mcp-client`, so Codex Desktop calls are reported as
`codex_cli`. Agent-key invocations are recorded but never attributed
to a person. No configuration is needed; unknown clients are recorded
without a harness.
