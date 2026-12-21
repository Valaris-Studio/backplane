# Changelog

Every public change to Backplane, newest first. Components use independent
version lines:

| Component | What it is | Release status | Get it |
| --- | --- | --- | --- |
| **Platform** | The web app, API and database you self-host | [0.1.4-preview.8](#platform-v0.1.4-preview.8) | [Platform releases and source archives](https://github.com/Valaris-Studio/backplane/releases?q=platform-v) |
| **Runner** | Optional CLI that drives your own coding agent through board work | [0.8.11](#v0.8.11) | [Binaries](https://github.com/Valaris-Studio/backplane/releases/tag/v0.8.11) · `ghcr.io/valaris-studio/backplane-runner:0.8.11` |
| **MCP server** | Connects any MCP client to your boards | [0.10.4](#mcp-server-v0.10.4) | [`backplane-mcp` on PyPI](https://pypi.org/project/backplane-mcp/) |
| **Companion desktop** | Local session capture and desktop controls | 0.1.1-preview.6 beta | [Signed macOS beta and setup](companion/README.md#macos-desktop-preview) |

A platform release never republishes the runner or MCP server; each entry
says which versions it was qualified with. Upgrade the platform before the
runner. Backplane coordinates the agents you bring; it ships no model or
intelligence of its own.

**Preview releases.** Versions with a `-preview.N` suffix are pre-releases:
installable and tested, but interfaces and data formats may still change
between previews. Each preview entry lists its known limitations. Runners are
experimental.

Entries follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
grouped as Added, Changed, Fixed, Security and Removed. The MCP server also
keeps its own detailed per-tool history in
[`mcp-server/CHANGELOG.md`](mcp-server/CHANGELOG.md).

---

<a id="unreleased"></a>

## Unreleased

Merged changes that are not yet part of a published release.

### Platform

#### Added

- Backplane tells people when the MCP server behind one of their API keys is
  older than the version this instance recommends. Their agent reads it in
  `whoami` and, from MCP server 0.10.5, once per session in a tool result. The
  person gets one notification per key and recommended version, and the API
  keys list shows the version each key's server reported, with a prompt to
  copy for their agent. Nothing updates by itself. Runner keys and keys the
  Companion created get no notice: the runner and the Companion choose the
  version they start.
- The connection wizard writes the recommended version
  (`backplane-mcp==<version>`) instead of the package without a version, so a
  configuration says what it runs and updating is changing one number.
- `MCP_RECOMMENDED_VERSION` overrides the version an instance recommends, or
  turns recommendations off with `off`. Empty recommends the version the
  platform release was qualified with.
- Home shows activity across your workspaces and how many decisions need
  your answer in each one. Open a workspace by name, preview it from the rest
  of the row, or follow the count to your pending questions.

#### Changed

- Resize the panels on Home and in the Resolution center with the mouse or
  keyboard. On wide screens you can read the source and compose an answer
  alongside the inbox. On smaller screens you can move between them.
- Board and workspace notes use the available width in both reading and
  editing modes. Board and workspace settings have section indexes, and
  the Skills library keeps your search when you return from a skill.

#### Fixed

- When a shared delivery limit blocks a decision request, the dialog
  explains why and lets you keep the draft while the source stays open.
  Resuming shows a fresh preview and requires confirmation before sending.
- Companion uploads can continue when a tool's output contains a NUL
  character.

#### Security

- Update the development server to Vite 6.4.6 and the development tools'
  semver dependencies to 6.3.2 and 7.8.6.

---

## Companion desktop 0.1.1-preview.6

`companion` `beta` · [macOS download and setup](companion/README.md#macos-desktop-preview)

#### Changed

- Companion skips repeated reads of unchanged Desktop transcripts and
  stops searching for new sessions while paused. Resuming starts a fresh
  scan. Previously known files still advance past excluded data.
- The local OTLP receiver skips internal Codex signals the bundled
  collector would ignore. A thread waiting for its hook takes priority
  over telemetry still waiting for a trace link. Local `status` counters
  distinguish those cases when the buffer fills or an event expires.

#### Fixed

- A collector file that starts with a full 64 KiB event is readable,
  including the events that follow it.

#### Known limitations

- The universal installer requires macOS 13 or later. Linux and Windows
  users can build the desktop client from source.
- Pending Codex events can still expire after 30 seconds or be dropped
  when the local buffer fills. Pausing clears pending events.

---

## Companion desktop 0.1.1-preview.5

`companion` `beta` · [macOS download and setup](companion/README.md#macos-desktop-preview)

#### Security

- Local and observed server pauses discard incoming Codex telemetry and
  separate capture periods across restarts. Resuming excludes delayed
  events, hooks in transit and transcript entries from the paused period.

#### Changed

- Idle pauses scan history less often. Resuming triggers a fresh pass.
  Records already in the upload queue get a turn before new inputs and
  history scans, with the same batch limits and retry delays.
- The local `status` report groups recent hook failures by agent, Companion
  version, stage and cause. It keeps the historical total.

#### Fixed

- Large transcript lists can reload after a restart even when the saved
  paths exceed 1 MiB.

#### Known limitations

- The universal installer requires macOS 13 or later. Linux and Windows
  users can build the desktop client from source.
- A remote pause takes effect when the device receives it. Companion can
  still upload records captured before the pause. Resuming may discard
  telemetry still in transit or missing a reliable timestamp.

---

## Companion desktop 0.1.1-preview.4

`companion` `beta` · [macOS download and setup](companion/README.md#macos-desktop-preview)

#### Fixed

- Reduce background CPU work by reusing unchanged scope and session inputs,
  avoiding redundant transcript scans on upload wake-ups, and reading paused
  transcripts less often while keeping control checks responsive.
- Read capture histories up to 16 MiB so valid larger histories are retained.

#### Security

- Update the desktop development server and test tools. The build no longer
  pulls in `extract-zip` or `basic-ftp` through browser tooling.
- Remove the unused ZIP dependency from the updater. macOS updates still
  use signed tar archives.

#### Known limitations

- The universal installer requires macOS 13 or later. Linux and Windows
  users can build the desktop client from source.
- Capture remains optional. Scope, pause, revocation and policy-expiry checks
  still apply. Installing an update does not enable capture.

---

<a id="mcp-server-v0.10.5"></a>

## MCP server 0.10.5 — TODO(publish-date)

`mcp` · Pending publication on PyPI

#### Added

- The server sends its version to Backplane and asks once per session whether
  the instance recommends a newer one. When it does, one tool result carries a
  line starting `[Backplane MCP update]` that names the version to set in the
  MCP client configuration, and `get_server_info` reports it under `update`.
  Nothing updates by itself, and a server a runner started stays silent.
  Requires a backend that reports `mcp_update` on `GET /api/me`; against an
  older one the server works as before.
- `get_server_info` reports `process_started_at` and `toolsets.startup`: the
  `VALARIS_MCP_TOOLSETS` value exactly as the process received it. Compare it
  with the configuration you expect to be in use.

#### Changed

- The toolsets hints say where a startup setting belongs: when two MCP
  definitions share a server name, the client launches only one of them. In
  Claude Code, `claude mcp get <name>` shows the one in use.
- When `request_decision` reaches a shared delivery limit, its response
  explains that nothing was sent or queued and asks the client to wait
  for approval before retrying.

---

<a id="platform-v0.1.4-preview.8"></a>

## Platform 0.1.4-preview.8 — 2026-12-11

`platform` `preview` · [Source archive and checksums](https://github.com/Valaris-Studio/backplane/releases/tag/platform-v0.1.4-preview.8)

#### Added

- A person's agent can request a decision for them in one call, with no
  confirmation in the app: through their personal API key, or through a remote
  MCP connection they allowed to **Ask for decisions as you**
  (`decisions:request`). The request is sent as the person and shows that their
  agent asked and through which key or connection. A person's own agent can ask
  that same person. Only the person asked answers, signed in to Backplane.
- Existing remote connections get the new permission under Connected agents,
  with **Edit access**. A connection with `resolution:read` alone keeps reading
  tracked asks and approvals, without decision requests.

#### Upgrade notes

- Back up PostgreSQL before upgrading from preview.7. The platform applies
  migration 148, which adds columns and one table. A preview.7 backend runs
  unchanged on that schema, so you can return to the earlier application
  without touching the database.
- Once an agent has sent a decision request, the database refuses the
  downgrade to revision 147: without the new columns that request would read
  as one its person confirmed by hand.
- Personal agents need the separately published MCP server 0.10.4 for
  `request_decision`. For remote connections, rebuild the remote MCP service
  from this release (the Compose overlay builds it), then allow the new
  permission for each connection that should ask for decisions.

---

<a id="mcp-server-v0.10.4"></a>

## MCP server 0.10.4 — 2026-12-11

`mcp` · [Package](https://pypi.org/project/backplane-mcp/0.10.4/)

#### Added

- In a personal MCP connection, page through received, paused and sent decision
  requests and their history. Filter by workspace to narrow the results.
- Set a name and choose signed generic JSON, Slack or Microsoft Teams Workflows
  when creating or updating a webhook.
- Ask a workspace member to decide on a card or note in one call with
  `request_decision`, sent as the person, and read the outcome with
  `get_decision_request`. Backplane records that an agent sent the request and
  through which key or connection; only the responder answers, signed in to
  Backplane. Remote connections get both tools when the person allows the new
  `decisions:request` permission. Requires a backend serving
  `POST /api/workspaces/{slug}/boards/{board_id}/decision-requests`.

#### Changed

- The default interactive toolset no longer carries `delete_resource`. Enable
  the `resources` toolset to get it back. `get_decision_request` is in the
  `activity` toolset, outside the default one; `get_my_resolution_center`
  already shows each outcome.

#### Security

- The MCP client omits webhook tool arguments, results and error text from
  invocation summaries. It still records the tool name and outcome.

---

<a id="platform-v0.1.4-preview.7"></a>

## Platform 0.1.4-preview.7 — 2026-12-11

`platform` `preview` · [Source archive and checksums](https://github.com/Valaris-Studio/backplane/releases/tag/platform-v0.1.4-preview.7)

#### Added

- Ask a personal agent for a briefing across accessible workspaces or within one
  workspace. It returns delivered mentions, workspace changes and pending shared
  approvals. The caller chooses the time window for mentions and changes.
- Keep track of an ask from a delivered mention and reopen or close it from the
  Resolution center. You can open the center from Home or the workspace sidebar.
  Tracking is private to the person who selected the ask.
- Self-hosters can enable remote MCP over HTTPS with the Compose overlay.
  People consent to workspaces and boards for each connection, including the
  option to include future boards in a selected workspace. Separate permissions
  allow card changes and read-only access to the person's Resolution center.
  People can review or revoke connections in their account settings.
- Select a question in a saved card, board note or workspace note and request
  a decision from another workspace member. The Resolution center groups
  received, sent and paused requests and shows both participants who closed
  each request. Each participant can return to its source while they have access.
- Workspace administrators can configure outgoing webhooks in Settings, select
  events and test deliveries. Destinations support signed generic JSON, Slack
  and Microsoft Teams Workflows.

#### Changed

- The card detail sheet has three tabs. Edit the description and properties in
  **Card**, find linked notes and sessions in **Related**, and inspect runs in
  **Execution**. Switching tabs preserves an in-progress card edit.
- Reopen decisions you sent or received directly from a card, board note or
  workspace note. When several requests are visible to you, choose one from
  the list. The Resolution center opens with the current workspace selected
  from its sidebar and with all workspaces selected from Home. Its badge
  counts requests you can answer now.
- Saving a board note keeps its editor open. Choose **Save & close** to leave
  the editor after saving.
- Backend tests reuse HTTP applications and SQLite schemas within each test
  worker while isolating application settings and database state between tests.

#### Fixed

- The **Discard** action stays legible in light and dark themes.
- Type `@` after a Shift+Enter line break in a card or note to mention a
  workspace member.

- When a capture record creates a session, a repeated event ID now uses its
  first occurrence for the session start and last-event times.

#### Security

- Update DOMPurify to 3.5.0 for HTML sanitization in the frontend and Mermaid.
  Frontend tooling now uses cross-spawn 7.1.1 and minimatch 11.0.10.
- Webhook tool receipts omit destination URLs and message content from
  invocation and execution summaries.

#### Upgrade notes

- Back up PostgreSQL before upgrading from preview.6. The platform applies
  migrations 140 through 147. If you need to roll back after accepting writes,
  preserve those changes before restoring an earlier backup.
- Returning from revision 146 to 145 drops webhook names and payload formats.
  Returning from 145 to 144 drops decision requests and their delivery records.
  Keep a copy of these records if you will need to restore them after upgrading again.
- Revision 147 supports decisions on workspace notes. Once a preview or request
  for a workspace note exists, the database refuses the downgrade to 146. To keep
  those records during an application rollback, use a backend compatible with 147.
- Remote MCP requires an HTTPS origin and explicit setup. See the in-app
  installation guide for the remote MCP overlay.
- Personal agents use the separately published MCP server 0.10.3 for private
  tracking and the Resolution center. Remote connectors need the person's
  consent to read the center and can see only the workspaces and boards granted
  to that connection.

---

<a id="mcp-server-v0.10.3"></a>

## MCP server 0.10.3 — 2026-12-08

`mcp` · [Package](https://pypi.org/project/backplane-mcp/0.10.3/)

#### Added

- Personal agents can track an ask in a delivered mention privately, manage watches across sessions and read their Resolution center alongside pending shared approvals. Requires a backend serving `/api/me/resolution-center`.

---

<a id="mcp-server-v0.10.2"></a>

## MCP server 0.10.2 — 2026-12-08

`mcp` · [Package](https://pypi.org/project/backplane-mcp/0.10.2/)

#### Added

- Personal agents can call `get_my_briefing` with a time window to find delivered mentions, recorded changes and currently pending shared approvals across accessible workspaces. Requires a backend serving `/api/me/briefing`.

---

<a id="platform-v0.1.4-preview.6"></a>

## Platform 0.1.4-preview.6 — 2026-12-03

`platform` `preview`

This source release adds the backend routes used by runner 0.8.11 and MCP
server 0.10.1 for managed and binary skills.

#### Added

- Choose who can publish and bind skills in workspace settings. The default
  reserves those actions for admins and owners. A trusted team can also let
  members manage skills and review agent proposals.
- Compare skill versions, restore a previous version as a new publication,
  or download a version as a ZIP. Bundles can contain binary files and keep
  executable file modes. Boards pinned to a specific version keep that pin.
- Share a direct link to a saved note revision from its history.

- Import a skill from a public GitHub repository in the browser: name a
  repository or pick a suggested source, choose a skill, then review the
  draft and publish, keep or discard it. `SKILLS_IMPORT_SOURCES_FILE`
  replaces the suggested sources.
- Discard an unpublished skill draft. Its version number is never issued
  again.
- Check an imported skill for upstream changes when you ask. The check writes
  no version; an available update opens the import review with the diff.
- The skills page is one searchable list with draft and proposal status, and
  a guide explains how skills work in agent sessions and automated runs. Each
  skill says how to use it, with prompts to copy.
- The workspace dashboard's activity trend shows stacked bars by type or by
  person, with filters, a summary and a table view. Days follow the viewer's
  time zone.

#### Changed

- A skill proposal from a person's key is refused with the stable code
  `use_save_skill`, and the message names `save_skill`.
- The approvals inbox offers Decide on a skill proposal only to people who may
  publish it; others see who can.
- Menus across the app can be used from the keyboard.

#### Security

- Patch React Router to 7.18.5 for its route-manifest and deserialization
  advisories, cross-spawn to 7.1.0 for Windows batch command injection,
  and minimatch to 11.0.8 for pattern compilation and cache exhaustion.

- Upgrade i18next to 26.3.4 to prevent deep catalog merges from modifying shared built-in objects (GHSA-6jcc-5g8w-32mx).

#### Fixed

- Companion uploads containing a null character can complete on PostgreSQL
  while preserving the original content.
- History, notifications and execution lists accept date filters that carry a
  time zone; they answered an error on Postgres.

#### Upgrade notes

- Upgrade the backend before using runner 0.8.11 or MCP 0.10.1 skills features.
  This release includes binary manifests, individual file downloads,
  executable-file metadata and the matching skill save/import routes.
- Migrations 138 and 139 add upstream-check metadata and a version high-water
  mark. Migration 139 also clears origins and board bindings for unarchived
  skills that have no versions; inspect those rows before upgrading.
- During a rolling upgrade, wait until every old backend replica has stopped
  before using **Discard draft**. Earlier replicas do not track discarded
  version numbers.
- `SKILLS_IMPORT_SOURCES_FILE` optionally supplies the browser's suggested
  import sources. Without it, the built-in suggestions are used.

#### Known limitations

- Companion 0.1.1-preview.4 is a separate beta candidate. A platform upgrade
  does not replace an installed Companion application.

---

<a id="v0.8.11"></a>

## Runner 0.8.11 — 2026-11-30

`runner` · [Binaries](https://github.com/Valaris-Studio/backplane/releases/tag/v0.8.11)

#### Added

- Download binary skill files under individual deadlines and verify their
  declared size and SHA-256 before materializing them.
- Preserve executable skill-file modes and support `.agents/skills` through
  `llm.codex_skills_root`, with `.codex/skills` remaining the default.

#### Fixed

- Remove runner-managed skills after a board unbinds or disables them, and
  reconcile skills when changing discovery roots. Preserve unmanaged and
  git-tracked files; a failed fetch does not count as an empty skill list.
- Clean up partial pipeline skill setup and use a new cache namespace for the
  updated file metadata.

#### Upgrade notes

- Generated MCP configurations pin `backplane-mcp==0.10.1`. Existing custom
  launch settings are preserved.
- Binary skills require backend support for `binary=manifest` and per-file
  downloads; executable files require the `executable` metadata flag. Upgrade
  the backend before enabling these features. Platform 0.1.4-preview.5 lacks
  the newer skills routes and is not a qualified pair for runner 0.8.11 and
  MCP 0.10.1. See [runner compatibility](runner/README.md#release-compatibility).

---

<a id="mcp-server-v0.10.1"></a>

## MCP server 0.10.1 — 2026-11-30

`mcp` · [Package](https://pypi.org/project/backplane-mcp/0.10.1/)

#### Changed

- `propose_skill` called from a person's session saves through `save_skill`
  and says so in its hint, instead of failing. Other refusals are unchanged.
- The server instructions and the `implement`, `ship` and `improve_skill`
  prompts say that people's sessions use `save_skill` and `propose_skill` is
  for runners.

#### Upgrade notes

- Saving a person's proposal needs a platform release that refuses it with
  `use_save_skill`. On an older platform the old refusal passes through
  unchanged.

---

<a id="mcp-server-v0.10.0"></a>

## MCP server 0.10.0 — 2026-11-30

`mcp` · [Package](https://pypi.org/project/backplane-mcp/0.10.0/)

#### Added

- `save_skill` creates a skill or saves a new version in one call. People and
  interactive agents with skill rights publish directly; a runner's save waits
  for approval by a workspace member with skill rights.
- `restore_skill` republishes an earlier version's files as a new version.
- `import_skill` imports a skill from a public GitHub repository as an
  unpublished draft.
- `get_skill` lists version history and per-file diffs, and lists binary files
  by digest and size instead of inlining them.

#### Upgrade notes

- `save_skill` is in the default tool set. `get_card_verdict`,
  `get_upload_url`, `reorder_columns` and `create_workspace` left it and need
  `enable_toolsets` first.
- These tools need a platform release that carries the matching skill routes.
  See `mcp-server/CHANGELOG.md` for the full list.

---

<a id="v0.8.10"></a>

## Runner 0.8.10 — 2026-11-11

`runner` · [Binaries](https://github.com/Valaris-Studio/backplane/releases/tag/v0.8.10)

#### Fixed

- Include the atomic runtime library required by Node.js in the Debian runner
  container. This fixes the missing `libatomic.so.1` error during coding-agent
  CLI installation.

#### Upgrade notes

- Supersede the incomplete 0.8.9 distribution with coordinated native binaries
  and a container image. The 0.8.9 source tag remains unchanged.
- Pair with platform 0.1.4-preview.5. Newly generated MCP configurations still
  use `backplane-mcp==0.9.5`; existing custom launch settings are preserved.
  Upgrade the platform first and keep required-context policies and budgets
  inactive until the participating fleet and rollback runtime are compatible.
  Installing an update does not enable a policy.

---

<a id="platform-v0.1.4-preview.5"></a>

## Platform 0.1.4-preview.5 — 2026-11-11

`platform` · [Source archive](https://github.com/Valaris-Studio/backplane/releases/tag/platform-v0.1.4-preview.5)

#### Fixed

- Include the runner container's Node.js runtime dependency in the source
  archive, so building the optional runner image does not fail with a missing
  `libatomic.so.1` library.

#### Changed

- Supersede preview.4 before artifact publication. This preview includes the
  interactive context, session-reading and project-navigation changes described
  in the [preview.4 entry](#platform-v0.1.4-preview.4).

#### Upgrade notes

- Use runner 0.8.10, MCP 0.9.5 and Companion desktop beta 0.1.1-preview.3.
  Upgrade the platform before clients. Companion is optional, capture stays
  disabled by default, and its beta channel and updater key are unchanged.
- Interactive board and card context works without captured sessions. Fetch
  relevant governing notes or definitions identified by the snapshot's
  omissions before acting; unknown authorship remains labelled as unknown.

#### Known limitations

- Context snapshots are bounded and do not establish session-index coverage
  or prove that an agent followed up on omissions.
- The optional Compose runner profile still requires operator configuration,
  including mounts for both runner YAML and the referenced MCP JSON.
- Runners remain experimental. Keep required-context policies and budgets in
  legacy mode until the participating fleet and rollback runtime are compatible.

---

<a id="v0.8.9"></a>

## Runner 0.8.9 — 2026-11-06

`runner` · [Source tag](https://github.com/Valaris-Studio/backplane/tree/v0.8.9)

> **Distribution status:** Container publication failed because the Node.js
> runtime could not load `libatomic.so.1`. The immutable source tag is preserved;
> use [runner 0.8.10](#v0.8.10) for the coordinated distribution.

#### Changed

- Newly generated MCP configurations use `backplane-mcp==0.9.5`, including
  interactive bootstrap context and atomic note updates. Existing custom
  configurations, toolsets and allowlists remain unchanged.

#### Upgrade notes

- Pair with platform 0.1.4-preview.4. Upgrade the backend first and deliberately
  update older generated MCP package arguments. Keep required-context policies
  and budgets inactive until every participating and rollback runtime supports
  them; installing a runner does not enable a policy.

---

<a id="platform-v0.1.4-preview.4"></a>

## Platform 0.1.4-preview.4 — 2026-11-06

`platform` · [Source tag](https://github.com/Valaris-Studio/backplane/tree/platform-v0.1.4-preview.4)

> **Distribution status:** Superseded before artifact publication. The immutable
> source tag is preserved; [preview.5](#platform-v0.1.4-preview.5) includes the
> corrected dependency for the optional runner image build.

#### Upgrade notes

- Use runner 0.8.9, MCP 0.9.5 and Companion desktop beta 0.1.1-preview.3.
  Upgrade the backend before clients. Companion remains optional and capture
  remains disabled by default; the desktop release retains its existing updater
  key and beta channel.
- Interactive board and card context works without captured sessions. Read the
  declared omissions and fetch relevant governing notes or definitions before
  acting. Legacy notes with unknown authorship remain labelled as unknown.

#### Known limitations

- Context snapshots are bounded; they do not contain the full project history
  or establish that an agent followed up on omissions. Historical session
  indexing and coverage remain separate from the interactive snapshot.
- Runners remain experimental. Keep required-context policies and budgets in
  legacy mode until the participating fleet and rollback runtime are compatible.

#### Added

- Read labelled interactive card context with a named bootstrap purpose and a
  version 0 manifest of inclusions and omissions. Board briefings include
  pinned-note bodies within their size budget. No captured session is required.
- Find your active and recent captured sessions on Home, with global filters
  and pagination in a dedicated list across accessible workspaces. Capture
  state remains distinct from runner execution.
- Open resources by exact identity, including items outside the current
  folder or filters, and return with folder and filter context preserved.
- Share an exact board timeline moment, open its current card, note or
  resource, and return to the same unexpired replay. Missing or expired
  moments and unavailable current targets are explicit.
- Backfill older retained session text with a bounded, resumable command
  and coverage reports that distinguish indexed, pending and unavailable data.
- Compare a published note with its original handoff when an authorized
  publication record is available. Older records without saved text explain
  that limitation instead of presenting an invented diff.
- Query your session metadata across accessible workspaces through one
  owner-scoped API, with global filtering and pagination.
- Record committed note changes from the UI and MCP, with authorized revision
  and comparison APIs. Existing notes gain an honest baseline on their first
  edit; revisions remain available until the note is deleted.
- Search retained session text through an owner-only API, with exact result
  anchors, bounded continuation and explicit indexing and availability coverage.
  Historical indexing is tracked separately from a completed search scan.
- Read captured sessions in peer Timeline and Transcript views. Jump to recent,
  beginning, earlier or later evidence, or open a linked record directly in a
  bounded window.
- Inspect content linked to an individual captured call, with source and
  coverage details, explicit raw-record and media controls, and independent
  history loading.
- Inspect the captured calls supporting a linked card or note, separately for
  changed and consulted work. Each call explains whether its relationship was
  matched exactly or by timing, with explicit earlier-history loading.
- Refresh session evidence deliberately and continue to captured content for
  a reviewed handoff without losing the selected excerpt or pending note save.

#### Changed

- Follow related work and return with filters, selection and useful reading
  position preserved. Dirty cards and notes require an explicit save or
  discard decision; pending handoff drafts remain available within the tab
  until reload or access loss.
- Selected evidence and note drafts survive transcript navigation. Fresh source
  checks protect preview and sharing; uncertain note saves retain the same
  retry identity.
- Capture-level descriptions explain policy limits; event coverage does not
  imply that all content was collected. Prompt labels remain neutral about
  who supplied the text.
- Explicit evidence refresh updates loaded content previews while preserving
  excerpt selection and reviewed note drafts.
- Session pages explain how to connect Companion when capture is unavailable,
  including when older sessions fall outside the selected period.
- Evidence counts describe loaded calls; filtered timelines no longer imply
  that omitted activity was idle time. Updated copy is available in English,
  Spanish and Brazilian Portuguese.

#### Fixed

- Session finalization safely handles NUL characters in text previews.
- PostgreSQL session coverage aggregation avoids repeated content lookups while
  preserving the existing query behavior for SERIALIZABLE transactions.
- Session updates refresh each workspace once, including while its sidebar is
  collapsed, so one event burst no longer starts competing requests for
  loaded evidence.
- Frontend image upgrades preserve inherited asset URLs until their recorded
  expiry, even when deployments exceed the default five-release history cap.
- Codex configuration-conflict guidance describes unconfirmed management of
  OpenTelemetry settings and shows any separate restart requirement.
- Companion recognizes Pi codemode output that was truncated into a spill
  file without reading that file, and applies Metadata and Standard capture
  limits to structured tool output.
- Failed session-history checks remain distinct from an empty capture history.
- Linked work opens in its authorized workspace. Unavailable targets hide
  retained titles and links, and losing session access cancels private reads
  and removes cached evidence.

---

<a id="mcp-server-v0.9.5"></a>

## MCP server 0.9.5 — 2026-11-03

`mcp` · [Package](https://pypi.org/project/backplane-mcp/0.9.5/)

#### Added

- Read labelled bootstrap context at claim time with
  `get_card(include_context=True)`. The snapshot names its purpose and includes
  a version 0 manifest of included and omitted records with authorized digests.
  It works without captured sessions and creates no execution or delivery receipt.
- Board briefings include pinned-note bodies within the existing 32,000-character
  budget and explain omitted content. Directives, human notes and quoted agent
  work remain distinct; legacy notes retain unknown-author labels.

#### Changed

- Note edits commit content and metadata atomically, with optional revision,
  digest and retry guards. Agent credentials cannot pin, unpin or edit pinned notes.

#### Upgrade notes

- Deploy a matching backend before using the context snapshot and atomic note
  editing. The backend must support card reads with `include_context` and
  `/notes/{note_id}/edit`; this package does not update a self-hosted backend.
  Older backends may ignore the context parameter, so verify that the returned
  card contains `context.purpose="bootstrap"` and `context.manifest.schema_version=0`.
  Note editing fails without its endpoint instead of falling back to split writes.
- Install `backplane-mcp==0.9.5` and restart the MCP server/connection to refresh
  its schema. Preserve credentials, toolsets and allowlists. Existing deprecated
  aliases remain available until 0.10.0; no runner upgrade is included.

<a id="platform-v0.1.4-preview.3"></a>

## Platform 0.1.4-preview.3 — 2026-10-16

`platform` `preview` · [Source archive](https://github.com/Valaris-Studio/backplane/releases/tag/platform-v0.1.4-preview.3)

#### Changed

- Session pages put captured content before secondary diagnostics and keep
  excerpt review and selection counts within reach while reading.
- Navigate directly to loaded transcript items without changing the selected
  excerpt. The reader distinguishes loaded content from items still to load.
- Reviewed notes show their destination and audience beside the save action,
  preserve the reviewed request when a save response is lost, and link to the
  confirmed note and optional card after saving.
- Execution receipts explain the selected context before the full prompt.
  Historical invocation selection and exact retained prompt copying stay intact.
- Updated reader and handoff copy is available in English, Spanish and
  Brazilian Portuguese.

#### Fixed

- Reviewed handoffs survive compact-section changes, resizing and temporary
  session refresh failures. Losing access to the session removes its private
  preview and captured-content cache.
- A save that finishes while its dialog is hidden can be dismissed, allowing
  another excerpt to be prepared.

#### Upgrade notes

- This frontend update introduces no API changes or database migrations.
  Existing capture settings and source-access rules remain in effect; sharing
  a reviewed note does not grant access to the owner's private session.
- Runner 0.8.8, MCP server 0.9.4 and Companion 0.1.1-preview.2 retain their
  independent versions. This platform release does not republish those clients.
- Navigation covers loaded captured items, not a complete session analysis.
  Existing preview capture, privacy and upgrade limitations still apply.

---

<a id="mcp-server-v0.9.4"></a>

## MCP server 0.9.4 — 2026-10-15

`mcp` · [Package](https://pypi.org/project/backplane-mcp/0.9.4/)

#### Security

- Require MCP SDK `>=1.30.0,<2` to address CVE-2026-59951: stateful Streamable
  HTTP sessions now have finite idle and capacity limits and release ended or
  refused sessions. Stdio is outside this advisory.

#### Upgrade notes

- Upgrade the independent MCP package to 0.9.4 and restart the server/connection;
  credentials, toolsets, allowlists and the tool catalog stay compatible.
- MCP launched from an older platform source archive needs the 0.9.4 package
  or `mcp-server-v0.9.4` source. Existing platform archives retain their original
  MCP lockfiles; platform, runner and Companion releases are unchanged.

---

<a id="platform-v0.1.4-preview.2"></a>

## Platform 0.1.4-preview.2 — 2026-10-15

`platform` `preview` · [Source archive](https://github.com/Valaris-Studio/backplane/releases/tag/platform-v0.1.4-preview.2)

> Keep runner installation and upgrade guidance aligned across distribution channels.

#### Changed

- Setup downloads and documentation now target runner 0.8.8 with MCP 0.9.3 in
  English, Spanish and Brazilian Portuguese.
- Release notes distinguish GitHub archive checksums from raw native-binary
  checksums and describe the default container's coding-agent selection.

#### Upgrade notes

- Runtime behavior and migrations are unchanged from 0.1.4-preview.1. Its
  privacy, capture and upgrade limits still apply.
- Upgrade the platform before enabling runner required-context policies or
  budgets. Inventory and drain incompatible runners, and keep a compatible
  rollback runtime; an update does not enable a policy.
- Companion installers and completion-manifest v2 activation remain separate
  from this platform release.

---

<a id="v0.8.8"></a>

## Runner 0.8.8 — 2026-10-15

`runner` `experimental` · [Binaries](https://github.com/Valaris-Studio/backplane/releases/tag/v0.8.8)

> Publish the prepared-context runner through the corrected release workflow.

#### Fixed

- Restore annotated runner tags in the disposable release checkout before
  building archives and container images. Remote release tags remain immutable.

#### Changed

- Clarify the separate GitHub archive and raw native-binary checksum channels.
  The default container build selects Claude Code; Codex CLI is an explicit
  custom-build option.

#### Upgrade notes

- Runner behavior is unchanged from 0.8.7, including MCP 0.9.3, required-context
  preparation and context budgets. Published 0.8.7 raw binaries remain available
  without replacement; use 0.8.8 for the coordinated distribution channels.
- Pair with platform 0.1.4-preview.2. Inventory and drain incompatible runners
  before enabling required-context policies or budgets, and retain a compatible
  rollback runtime. Installing the binary does not activate a policy.
- Completion-manifest v2 activation is not part of this release.

---

<a id="platform-v0.1.4-preview.1"></a>

## Platform 0.1.4-preview.1 — 2026-10-15

`platform` `preview` · [Source archive](https://github.com/Valaris-Studio/backplane/releases/tag/platform-v0.1.4-preview.1)

> Read captured sessions privately, review selected evidence before sharing it,
> and inspect the context supplied to your coding agents.

#### Added

- Durable, authenticated media and resource content links keep note images and
  attachments readable after signed storage URLs expire.
- Documentation reads can select one anchored section, including a single MCP
  tool entry.
- Companion daemon and desktop source for scoped coding-session capture, with
  per-device controls, retention and private session readers.
- Session readers support bounded excerpts and an explicit handoff to card
  notes. Sharing an excerpt does not make the raw session public.
- Runner source can prepare mandatory context through the backend, record the
  dispatched input and acknowledge it before calling an agent. Optional context
  budgets bound configured inputs while preserving required context.

#### Changed

- Session and card views provide clearer capture status, reading and handoff
  controls across the registered interface languages.
- Frontend asset retention keeps up to five retired releases for seven days
  and supports history baked into replacement images. Mounted-volume retention
  is detected automatically, excluding memory-backed tmpfs; set
  `RETAIN_ASSETS_TO_VOLUME` explicitly to enable or disable it.

#### Fixed

- Markdown note reads and writes preserve supported formatting, images and
  attachments. Card responses consistently include their column labels.
- Board context summaries bound repeated status text to keep project briefings
  compact.

#### Security

- Media reads enforce workspace, board and resource permissions. Resource
  registration verifies that the uploaded object exists.
- Local storage responses and rich text handling reject unsafe media and link
  URLs, including approval text and payloads.
- Session content remains owner-private; excerpt handoff checks access to the
  destination card. Context preparation, acknowledgement and replay recheck
  current authorization.

#### Upgrade notes

- Upgrade the platform before using runner 0.8.7 and MCP 0.9.3. Runners 0.8.5 and 0.8.6
  do not implement the required-context protocol; keep policies in legacy
  mode until every participating runner and the rollback runtime are compatible.
- Companion source is included. Desktop installers and automatic updates are
  separate distributions; this platform archive does not install Companion.
- Companion and rich capture remain disabled by default. Enable them deliberately
  and configure device scope, capture level and retention before collecting data.
- The source backend applies migrations through 122 even when these features are
  disabled. Back up and qualify upgrades from the installed version before use.
  Schema compatibility alone does not qualify an older runtime for rollback:
  keep context policies in legacy mode with no budgets until all workers and
  runners, including the rollback runtime, support the enabled policies.
- MCP 0.9.3 adds provenance-bearing, retry-safe excerpt-note creation and
  requires this platform API. Existing MCP 0.9.2 installations continue to
  support ordinary notes without the new excerpt parameters.

---

<a id="v0.8.7"></a>

## Runner 0.8.7 — 2026-10-15

`runner` · [Raw binary checksums](https://storage.googleapis.com/backplane-artifacts/runner/v0.8.7/SHA256SUMS)

> **Distribution status:** Raw macOS, Linux and Windows binaries were published.
> GitHub archive and container publication stopped at an annotated-tag checkout
> conflict. The immutable tag and raw binaries are preserved; 0.8.8 fixes the
> release workflow for the coordinated channels.

> Dispatch the authorized context prepared by your platform, with explicit
> receipts and bounded inputs.

#### Added

- Prepare and acknowledge backend-selected mandatory context before invoking
  the configured coding agent. Missing or stale required context fails before
  the provider runs.
- Support configured context budgets and preserve required context within the
  backend's authorization and freshness contract.

#### Fixed

- Harden resumed coding-agent launches and artifact readiness checks against
  the supported CLI contract.

#### Security

- Update the Go toolchain and networking dependencies used by release binaries.

#### Upgrade notes

- Upgrade to platform 0.1.4-preview.1 before enabling required-context policies.
  Inventory and drain incompatible runners and keep a compatible rollback
  runtime before activation. Installing the binary does not activate a policy.
- Completion-manifest v2 activation is not part of this release.
- Raw native binaries cover macOS, Linux and Windows on arm64 and amd64.
  GitHub archives and the GHCR image were not published for this version.

---

<a id="mcp-server-v0.9.3"></a>

## MCP server 0.9.3 — 2026-10-15

`mcp-server` · [PyPI](https://pypi.org/project/backplane-mcp/0.9.3/)

> Save a reviewed session excerpt with its provenance and a stable retry key.

#### Added

- `create_note` accepts `client_request_id` and `excerpt_source` for a
  board-scoped reviewed excerpt. The backend verifies source ownership,
  destination access and freshness; an identical retry returns the original
  note. Recipients receive the saved note, not access to its private source.

#### Upgrade notes

- Excerpt saves require a backend with `/notes/from-excerpt`. An older backend
  returns an error rather than silently creating a note without retry safety.
  Ordinary `create_note` calls are unchanged.
- Preserve credentials, custom toolsets and allowlists. Restart the MCP
  server/connection to refresh the tool schema. This MCP release does not deploy
  the platform, upgrade the runner or publish a Companion installer.

[Full MCP notes](mcp-server/CHANGELOG.md#093---2026-10-15)

---

<a id="mcp-server-v0.9.2"></a>

## MCP server 0.9.2 — 2026-10-07

`mcp-server` · [PyPI](https://pypi.org/project/backplane-mcp/0.9.2/)

> Agents can attach files in one call, and the tool list loads lighter.

#### Added

- `upload_resource` uploads a file and registers it as a resource in one
  call, so an agent can attach a screenshot or a report to a note without a
  shell. It takes a local `path` (only when the server runs over stdio, up to
  25 MiB, never a secret-looking file such as `.env` or an SSH key) or the
  bytes as `content_base64` (up to 5 MiB), and returns `content_url` plus a
  ready-to-paste `embed_markdown` line.

#### Changed

- Tool descriptions state each tool's contract, and the usage notes they
  carried moved to the tool's entry in the in-app MCP reference. A
  description ending in "See docs." has more there. The tool list a client
  loads shrinks from about 110 KB to 96 KB; no existing tool or parameter
  changes.
- `get_project_context` keeps its reply under 32,000 characters. Over that,
  it trims the biggest sections first and says what it cut in `_size_capped`
  and `_hint`. The platform's board summary also keeps only each column's 8
  most common card statuses and counts the rest as `_other`, so a board whose
  agents write progress logs into card status no longer floods the briefing.
- `get_download_url` and `create_resource` (for an uploaded file) return
  `content_url`, a stable link to embed in notes that keeps working after
  the signed `download_url` expires. `create_resource` reads the file's type
  and size from the stored object, and registering before the upload fails
  with 422 `object_not_uploaded` and a hint to upload first.

#### Fixed

- `update_note.anchor_heading` again says heading matching is trimmed as well
  as case-insensitive.

#### Upgrade notes

- Reading one tool's entry (`read_documentation` with
  `slug="mcp-tool-catalog#tool-<name>"`) needs a platform release with
  anchored documentation reads. Older platforms answer 404 for such a slug and
  still serve the whole section.
- `content_url` needs a platform release with durable media links; older
  platforms return none from `get_download_url` and serve no `/content`
  route.

[Full MCP notes](mcp-server/CHANGELOG.md#092---2026-10-07)

---

<a id="mcp-server-v0.9.1"></a>

## MCP server 0.9.1 — 2026-10-05

`mcp-server` · [PyPI](https://pypi.org/project/backplane-mcp/0.9.1/)

> Note writes answer briefly, and text that looks like JSON stays text.

#### Changed

- `create_note` and `update_note` receipts no longer echo the note body. They
  report `content_chars`, the stored body's size, instead. Pass
  `return_content=True` to get the stored content back as before.

#### Fixed

- Optional text parameters, such as `update_note.content` and
  `update_card.description`, keep JSON-looking text as text instead of
  rejecting it with "Input should be a valid string".
- Card responses include `column_name` and `column_type` on every path, not
  only from `search_cards`. This needs a platform release that includes the
  matching backend change; older platforms still return `null` outside search.

[Full MCP notes](mcp-server/CHANGELOG.md#091---2026-10-05)

---

<a id="v0.8.6"></a>

## Runner 0.8.6 — 2026-10-05

`runner` · [Raw binary checksums](https://storage.googleapis.com/backplane-artifacts/runner/v0.8.6/SHA256SUMS)

#### Changed

- Published checksummed macOS, Linux and Windows binaries for arm64 and amd64.
  This version was distributed through the artifact bucket; it has no GitHub
  runner release.
- Generated MCP configurations select `backplane-mcp==0.9.1`.

#### Upgrade notes

- This version predates required-context preparation and context budgets.
  Upgrade to runner 0.8.7 with a compatible platform before enabling those
  policies. Existing versioned binaries and checksums remain unchanged.

---

<a id="platform-v0.1.3-preview.1"></a>

## Platform 0.1.3-preview.1 — 2026-10-05

`platform` `preview` · Qualified with runner 0.8.5 and MCP server 0.9.0 · No database migrations

> Fewer blank pages after upgrades, notifications that take you somewhere,
> and the MCP server 0.9.0 source.

#### Added

- The card detail panel lists the notes linked to the card and shows its
  branch name.
- Binding a loop template tells you when the board's done gate will be
  relaxed for a self-merge loop. Re-rendering a template never relaxes it.
- CI checks that the diagram renderer stays out of eagerly loaded frontend
  bundles.
- The repository now carries the MCP server [0.8.1](#mcp-server-v0.8.1) and
  [0.9.0](#mcp-server-v0.9.0) source.

#### Fixed

- Mention notifications show their target and link to it, and linked notes
  reopen from their deep link.
- Frontend deployments keep previously built assets, so pages that were open
  during an upgrade no longer go blank, and failed page loads recover.
- Spanish translations have their accents and diacritics back.

#### Security

- DOMPurify is updated to 3.4.16 for a low-severity sanitizer advisory.

#### Known limitations

- The in-app guides keep 15 screenshot placeholders. Their descriptions
  explain the intended views; they are not captured screenshots.

**Upgrade:** back up the database and uploaded files, then follow
[Self-hosting](https://github.com/Valaris-Studio/backplane/blob/platform-v0.1.3-preview.1/README.md#self-hosting).

[Release](https://github.com/Valaris-Studio/backplane/releases/tag/platform-v0.1.3-preview.1) ·
[Compare with 0.1.2-preview.2](https://github.com/Valaris-Studio/backplane/compare/platform-v0.1.2-preview.2...platform-v0.1.3-preview.1) ·
[#8](https://github.com/Valaris-Studio/backplane/pull/8),
[#9](https://github.com/Valaris-Studio/backplane/pull/9),
[#11](https://github.com/Valaris-Studio/backplane/pull/11)

---

<a id="mcp-server-v0.9.0"></a>

## MCP server 0.9.0 — 2026-10-04

`mcp-server` · [PyPI](https://pypi.org/project/backplane-mcp/0.9.0/) · Source public since platform 0.1.3-preview.1

> Tool calls are recorded without ever slowing a response down, and Intel
> Macs can install the server again.

#### Changed

- Each tool call is recorded as one private invocation outcome owned by the
  calling key, posted from a bounded background queue so a response never
  waits on the backend. A platform without the endpoint only loses the
  records, never a tool call. `get_server_info` reports the counts under
  `invocation_tracking`.
- Outcomes carry agent-neutral context from the MCP client (`harness`,
  `native_call_id`, `client_name`, `client_version`, `server_instance_id`),
  so a call can be matched with your coding agent's own record of it.
- The deprecated aliases from 0.7.0 remain callable; their removal moves to
  0.10.0.

#### Fixed

- Installs on Intel macOS work again: that platform is held on a
  `cryptography` release that still ships a prebuilt wheel.

#### Security

- Outcomes for `get_download_url`, `get_upload_url`, `create_agent` and
  `rotate_agent_key` keep no result summary, because signed URLs and new API
  keys are credentials. All recorded summaries redact signed-URL query values.
- Locked dependencies include PyJWT 2.15.1 and urllib3 2.8.0.

[Full MCP notes](mcp-server/CHANGELOG.md#090---2026-10-04)

---

<a id="mcp-server-v0.8.1"></a>

## MCP server 0.8.1 — 2026-09-30

`mcp-server` · [PyPI](https://pypi.org/project/backplane-mcp/0.8.1/) · Source public since platform 0.1.3-preview.1

#### Added

- An optional default board from `VALARIS_DEFAULT_WORKSPACE_SLUG`,
  `VALARIS_DEFAULT_BOARD_ID` and `VALARIS_DEFAULT_BOARD_NAME`. Tools fill a
  missing workspace or board argument from it; an explicit argument always
  wins. With none of them set, nothing changes.

#### Fixed

- `create_workspace` refuses a malformed slug before sending any request, and
  asks for an explicit slug when none can be derived from the name instead of
  falling back to a shared one.

[Full MCP notes](mcp-server/CHANGELOG.md#081---2026-09-30)

---

<a id="platform-v0.1.2-preview.2"></a>

## Platform 0.1.2-preview.2 — 2026-09-21

`platform` `preview` · Qualified with runner 0.8.5 and MCP server 0.8.0 · Database migration 108

> Skills keep an auditable history, and failed completion reviews can
> recover instead of stalling.

#### Added

- Skill revisions keep their source identity and audit history across edits
  and approvals. Authorized callers can read revision history through the API.
- A failed completion review can send the work back for one bounded round of
  source rework instead of leaving it stalled. Requires runner 0.8.5.

#### Changed

- Runner download guidance and supported coding-agent guidance (Claude Code,
  Codex CLI) are corrected in English, Spanish and Portuguese.
- Public examples use generic repository names and local paths.

#### Security

- OpenTelemetry dependencies are updated to 1.45.0.

#### Known limitations

- The in-app guides keep 15 screenshot placeholders, described in all three
  languages.

**Upgrade:** back up the database and uploaded files. Migration 108 runs
automatically at startup. Upgrade the platform before the runner.

[Release](https://github.com/Valaris-Studio/backplane/releases/tag/platform-v0.1.2-preview.2) ·
[Compare with 0.1.1-preview.1](https://github.com/Valaris-Studio/backplane/compare/platform-v0.1.1-preview.1...platform-v0.1.2-preview.2) ·
[#5](https://github.com/Valaris-Studio/backplane/pull/5),
[#6](https://github.com/Valaris-Studio/backplane/pull/6),
[#7](https://github.com/Valaris-Studio/backplane/pull/7)

<a id="platform-v0.1.2-preview.1"></a>

> **`platform-v0.1.2-preview.1` was tagged but never published.** Its release
> workflow was cancelled before packaging; 0.1.2-preview.2 is the release.

---

<a id="v0.8.5"></a>

## Runner 0.8.5 — 2026-09-21

`runner` `experimental` · Pairs with platform 0.1.2-preview.2 and MCP server 0.8.0

> Failed completion reviews get one bounded correction attempt.

#### Added

- With a compatible platform, a failed independent completion review can hand
  one correction attempt to the configured source agent, with the failed card,
  the candidate and the review finding in its context. Existing iteration,
  timeout and budget limits still apply.
- Recovery logs name the candidate, the failure finding and the recovery
  action. The runner finds recovery work across paginated results.

#### Changed

- Failed candidates stay unaccepted and dependent work stays blocked.
  Corrected evidence needs a fresh review, changed source needs a new
  candidate, and unresolved attempts return to you for inspection instead of
  repeating the same review.

#### Security

- OpenTelemetry and related dependencies are updated.

**Get it:** native binaries for macOS, Linux and Windows on amd64 and arm64
(verify with `SHA256SUMS`), or the Linux container
`ghcr.io/valaris-studio/backplane-runner:0.8.5`, which includes Claude Code and
Codex CLI. Authenticate the providers you configure before running work.

[Release](https://github.com/Valaris-Studio/backplane/releases/tag/v0.8.5) ·
[Runner guide](runner/README.md)

---

<a id="platform-v0.1.1-preview.1"></a>

## Platform 0.1.1-preview.1 — 2026-09-18

`platform` `preview` · Qualified with runner 0.8.4 and MCP server 0.8.0

> The first tagged platform release: a smoother first install and better
> mobile navigation.

#### Added

- Platform releases ship as a reproducible source archive with a
  `release.json` manifest and `SHA256SUMS`, tagged `platform-v*` and versioned
  independently from the runner and MCP server.

#### Fixed

- A failed attachment upload no longer leaves a successful-looking attachment
  behind, and the reverse proxy accepts uploads up to the documented limit.
- PostgreSQL passwords containing URL-reserved characters work without manual
  encoding.
- Database transactions finish before a successful API response is sent.
- Cold restore instructions wait for PostgreSQL to be ready and name the
  correct storage volume.
- Mobile navigation keeps account controls reachable and groups utility
  actions into an accessible menu.
- Workspace navigation stays on the current origin, and override validation
  is fixed.
- Office document previews are hardened, and Linux setup validation works
  again.

#### Security

- Dependency updates address reported security advisories.

[Release](https://github.com/Valaris-Studio/backplane/releases/tag/platform-v0.1.1-preview.1) ·
[Compare with the public launch](https://github.com/Valaris-Studio/backplane/compare/fb4d7ad5...platform-v0.1.1-preview.1) ·
[#4](https://github.com/Valaris-Studio/backplane/pull/4)

---

<a id="public-launch"></a>

## Public source launch — 2026-09-16

Backplane's source opened under its [licenses](LICENSES.md). At launch the
current releases were runner 0.8.4 and MCP server
[0.8.0](mcp-server/CHANGELOG.md#080---2026-09-15); earlier MCP history is in
[`mcp-server/CHANGELOG.md`](mcp-server/CHANGELOG.md).

Backplane is developed by the Valaris team and does not accept outside pull
requests; bug reports and feature requests are welcome in
[Issues](https://github.com/Valaris-Studio/backplane/issues). See
[CONTRIBUTING.md](CONTRIBUTING.md).
