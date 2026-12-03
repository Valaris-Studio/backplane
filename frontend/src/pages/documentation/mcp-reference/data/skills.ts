// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Intentionally English-only for Wave 2 per phase4-documentation-page.md §2.

import type { ToolDoc } from "./types";

// Author slice — categories: skills. The workspace skill library and its
// per-board bindings; skill files are served verbatim (open SKILL.md standard).
export const SKILLS_TOOL_DOCS: ToolDoc[] = [
  {
    name: "list_skills",
    category: "skills",
    kind: "read",
    description:
      "List the workspace skill library, or a board's effective skill set, with each skill's declared toolsets. Metadata only — file contents live behind get_skill.",
    params: [
      {
        name: "workspace_slug",
        required: true,
        description: "The URL slug identifying the workspace.",
      },
      {
        name: "board_id",
        required: false,
        description:
          "Board UUID or slug (backend-resolved). When given, returns the board's effective skill set instead of the full workspace library.",
      },
      {
        name: "include_archived",
        required: false,
        description:
          "Workspace listings hide archived skills by default; pass true to include them. Ignored when board_id is given.",
      },
    ],
    gotchas: [
      "Listings never inline file contents — install a skill by calling get_skill and writing each returned file verbatim into your local skills dir.",
      "With board_id, each skill also lists in uncovered_toolsets the toolsets the board's loop does not allow.",
    ],
    examplePrompt:
      "Using the Backplane MCP, list the skills available on the <board> board in <workspace>.",
    related: ["get_skill", "set_skill_binding"],
  },
  {
    name: "get_skill",
    category: "skills",
    kind: "read",
    description:
      "Fetch a skill version's files verbatim and its declared toolsets, or the skill's version history or a per-file diff. Omitting version resolves the latest published one.",
    params: [
      {
        name: "workspace_slug",
        required: true,
        description: "The URL slug identifying the workspace.",
      },
      {
        name: "slug",
        required: true,
        description: "The skill slug.",
      },
      {
        name: "version",
        required: false,
        description:
          "Explicit version number. Omit to fetch the latest published version; pass explicitly to fetch a specific version or a draft.",
      },
      {
        name: "file_path",
        required: false,
        description:
          "Path of a single file to return in full, bypassing the per-file truncation cap.",
      },
      {
        name: "history",
        required: false,
        description:
          "Pass true to list the skill's versions instead of files, newest first and 20 per page: version, status, author, credential kind, reason, creation time and the version it was restored from.",
      },
      {
        name: "before_version",
        required: false,
        description:
          "With history, return the page of versions older than this one. Use the next_before_version of the previous page.",
      },
      {
        name: "diff_from",
        required: false,
        description:
          "Return a per-file diff from this version to version, or to the latest published version when version is omitted.",
      },
    ],
    gotchas: [
      "Files longer than 6000 chars are truncated in the multi-file response (each one carries truncated: true, counted in _files_truncated). Fetch each one in full with file_path.",
      "A skill with no published version returns empty files; pass version explicitly to read a draft.",
      "Every file carries sha256, size and executable for the stored file, also when its content is truncated.",
      "Pass the returned version as base_version when you save a change with save_skill.",
    ],
    examplePrompt:
      "Using the Backplane MCP, fetch the pdf-tools skill from <workspace> and install its files locally.",
    related: ["list_skills", "save_skill", "restore_skill"],
  },
  {
    name: "save_skill",
    category: "skills",
    kind: "write",
    description:
      "Create a skill or save a new version. With skill rights it publishes directly; a runner's save waits for approval by a workspace member with skill rights.",
    params: [
      {
        name: "workspace_slug",
        required: true,
        description: "The URL slug identifying the workspace.",
      },
      {
        name: "slug",
        required: true,
        description: "The skill slug to create or to save a new version of.",
      },
      {
        name: "files",
        required: true,
        description:
          'Files as [{"path": ..., "content": ..., "executable": ...}], contents sent verbatim; executable is optional. Send a binary file as content_base64 instead of content. For a new skill this is the whole bundle and must include SKILL.md. For an existing skill it lists only the files to add or replace.',
      },
      {
        name: "reason",
        required: false,
        description: "Why the skill changed. Shown in the skill's history.",
      },
      {
        name: "base_version",
        required: false,
        description:
          "The version the change was made on, as returned by get_skill. Required for an existing skill; omit for a new one.",
      },
      {
        name: "delete_paths",
        required: false,
        description:
          "Paths to remove from base_version. Only for an existing skill; SKILL.md cannot be removed.",
      },
      {
        name: "board_id",
        required: false,
        description:
          "UUID of the board the skill came from. Required when a runner saves, so the board's skill proposal switch is consulted.",
      },
    ],
    gotchas: [
      "Read status in the result. published means the version is live, pending_review means it waits for approval and nothing is live yet, unchanged means the files already match the latest published version.",
      "A stale base_version returns a 409 with current_version. Call get_skill again, reapply the change to the current files and save with the new base_version.",
      "Do not wait or poll for an approval: carry on with the work.",
      "A person's key without skill rights is refused with a 403.",
    ],
    examplePrompt:
      "Using the Backplane MCP, save what we just worked out as a release-checklist skill in <workspace> and tell me the status it returned.",
    related: ["get_skill", "restore_skill", "list_skills"],
  },
  {
    name: "restore_skill",
    category: "skills",
    kind: "write",
    description:
      "Republish the files of an earlier published version as a new version. Nothing is written when the latest published version already has those files.",
    params: [
      {
        name: "workspace_slug",
        required: true,
        description: "The URL slug identifying the workspace.",
      },
      {
        name: "slug",
        required: true,
        description: "The skill slug.",
      },
      {
        name: "version",
        required: true,
        description: "The published version whose files to bring back.",
      },
      {
        name: "reason",
        required: false,
        description: "Why the version is restored. Shown in the skill's history.",
      },
    ],
    gotchas: [
      "Outside the default hand: call enable_toolsets with the skills toolset first.",
      "Agent-linked keys are refused with a 403.",
      "History is kept: the restore adds a version and status reports restored, or unchanged when nothing was written.",
    ],
    examplePrompt:
      "Using the Backplane MCP, restore version 2 of the pdf-tools skill in <workspace> because version 3 broke the merge step.",
    related: ["get_skill", "save_skill"],
  },
  {
    name: "import_skill",
    category: "skills",
    kind: "write",
    description:
      "Import a skill from a public GitHub repository as an unpublished draft. Without path it only lists the skills found in the source and imports nothing.",
    params: [
      {
        name: "workspace_slug",
        required: true,
        description: "The URL slug identifying the workspace.",
      },
      {
        name: "source",
        required: true,
        description:
          "The repository as owner/repo, owner/repo@ref, or a github.com repository, tree or SKILL.md URL.",
      },
      {
        name: "path",
        required: false,
        description:
          'The skill directory to import, as listed in the candidates; "." is the repository root. Omit to list candidates only.',
      },
      {
        name: "ref",
        required: false,
        description: "Branch, tag or commit to read. Omit for the default branch.",
      },
      {
        name: "slug",
        required: false,
        description: "The slug to save the skill under. Omit to derive it from the skill's name.",
      },
      {
        name: "exclude",
        required: false,
        description:
          "Paths relative to the skill directory to leave out: an exact file, or a directory prefix ending in /.",
      },
    ],
    gotchas: [
      "Outside the default hand: call enable_toolsets with the skills toolset first.",
      "An import never publishes: it lands as a draft version that a workspace member with skill rights reviews and publishes.",
      "Public GitHub repositories only. A private or missing repository answers 404.",
      "Agent-linked keys are refused with a 403.",
      "A 409 slug_taken carries context.suggested_slug: pass it as slug. A 413 skill_bundle_over_limit lists up to 50 files in context.files, the largest first: pass the ones to drop as exclude. SKILL.md, which cannot be left out, is never listed, but context.files_total and context.bytes_total count it with every other file the import would keep. A 404 skill_not_found_at_path lists up to 20 skill directories in context.candidates, of context.candidates_total.",
      "A 429 source_rate_limited carries context.reset_at; a 429 import_rate_limited carries context.retry_after_seconds; a 504 source_timeout means GitHub was slow: try again later. A 422 commit_not_on_default_branch asks for a branch or tag name. A 422 unsupported_file_names lists the files to exclude in context.paths.",
      "Read status in the receipt: created, new_version or unchanged. Importing a branch that has moved creates a new draft version.",
    ],
    examplePrompt:
      "Using the Backplane MCP, list the skills in acme/agent-skills, then import pdf-tools into <workspace> as a draft and show me the receipt.",
    related: ["get_skill", "save_skill", "list_skills"],
  },
  {
    name: "propose_skill",
    category: "skills",
    kind: "write",
    description:
      "Propose a skill or version as a draft that waits for approval by a workspace member with skill rights. Idempotent: the same files return the pending proposal.",
    params: [
      {
        name: "workspace_slug",
        required: true,
        description: "The URL slug identifying the workspace.",
      },
      {
        name: "slug",
        required: true,
        description: "The skill slug the proposal creates or versions.",
      },
      {
        name: "files",
        required: true,
        description:
          'The skill\'s files as [{"path": ..., "content": ...}] — SKILL.md plus any support files, contents sent verbatim.',
      },
      {
        name: "reason",
        required: false,
        description: "Why the skill changed. Shown in the skill's history.",
      },
      {
        name: "base_version",
        required: false,
        description:
          "The version the change was made on, as returned by get_skill.",
      },
      {
        name: "board_id",
        required: false,
        description:
          "Board UUID or slug (backend-resolved) to associate the proposal with — e.g. the board whose loop produced it.",
      },
    ],
    gotchas: [
      "Nothing is published until a workspace member with skill rights approves. Do not wait or poll for the decision.",
      "Name and description come from the SKILL.md frontmatter.",
      "File contents are sent verbatim on this write path — the 6000-char truncation cap only applies to reads via get_skill.",
      "For runners. The platform refuses a proposal from a person's session with a 403 use_save_skill; backplane-mcp 0.10.1 and newer then save the same files through save_skill and say so in _hint, which publishes at once with skill rights. With base_version, files the call does not send are kept.",
    ],
    examplePrompt:
      "Using the Backplane MCP, propose a pdf-tools skill for <workspace> from the files in my local skills directory.",
    related: ["save_skill", "list_skills", "get_skill"],
  },
  {
    name: "set_skill_binding",
    category: "skills",
    kind: "write",
    description:
      "Enable or disable a workspace skill on a board, optionally pinning a version. Idempotent — re-binding updates in place.",
    params: [
      {
        name: "workspace_slug",
        required: true,
        description: "The URL slug identifying the workspace.",
      },
      {
        name: "board_id",
        required: true,
        description: "The board UUID or slug (backend-resolved).",
      },
      {
        name: "skill_slug",
        required: true,
        description: "The slug of the workspace skill to bind.",
      },
      {
        name: "enabled",
        required: false,
        description:
          "Whether the skill is active on the board. Omit to leave an existing binding's state unchanged; a newly created binding defaults to enabled.",
      },
      {
        name: "pinned_version",
        required: false,
        description:
          "Version number to pin the board to. Omit to leave any existing pin unchanged; an unpinned board tracks the latest published version.",
      },
      {
        name: "clear_pin",
        required: false,
        description:
          "Pass true to remove an existing version pin, returning the board to tracking the latest published version. Mutually exclusive with pinned_version.",
      },
    ],
    gotchas: [
      "Omitting pinned_version leaves an existing pin as-is (PUT semantics of an omitted field) — it does not clear the pin; unpin with clear_pin: true.",
      "pinned_version and clear_pin together is an error — pin or unpin, not both.",
      "Agent-linked keys are refused with a 403.",
    ],
    examplePrompt:
      "Using the Backplane MCP, enable the pdf-tools skill on the <board> board in <workspace>, pinned to version 2.",
    related: ["list_skills", "get_skill", "next_assignment"],
  },
  {
    name: "list_skill_bindings_raw",
    category: "skills",
    kind: "read",
    description:
      "Raw view of a board's skill binding rows, disabled ones included. list_skills(board_id) is the effective set callers actually get.",
    params: [
      {
        name: "workspace_slug",
        required: true,
        description: "The URL slug identifying the workspace.",
      },
      {
        name: "board_id",
        required: true,
        description: "The board UUID or slug (backend-resolved).",
      },
    ],
    gotchas: [
      "Rows are configuration, not what agents get: a disabled binding or one resolving to no published version appears here but never in the board's effective set (list_skills with board_id).",
    ],
    examplePrompt:
      "Using the Backplane MCP, call list_skill_bindings_raw on the <board> board in <workspace> to show every configured skill binding, including disabled ones.",
    related: ["list_skills", "set_skill_binding", "remove_skill_binding"],
  },
  {
    name: "remove_skill_binding",
    category: "skills",
    kind: "write",
    description:
      "Unbind a skill from a board, deleting the binding row (enabled flag and pin included). Idempotent — removing a missing binding still succeeds.",
    params: [
      {
        name: "workspace_slug",
        required: true,
        description: "The URL slug identifying the workspace.",
      },
      {
        name: "board_id",
        required: true,
        description: "The board UUID or slug (backend-resolved).",
      },
      {
        name: "skill_slug",
        required: true,
        description: "The slug of the bound skill to remove.",
      },
    ],
    gotchas: [
      "Unbind destroys the row's configuration — any version pin is lost. To keep the pin but take the skill out of the effective set, disable it instead via set_skill_binding with enabled: false.",
      "Agent-linked keys are refused with a 403.",
    ],
    examplePrompt:
      "Using the Backplane MCP, unbind the pdf-tools skill from the <board> board in <workspace>.",
    related: ["set_skill_binding", "list_skill_bindings_raw"],
  },
  {
    name: "list_skill_catalog",
    category: "skills",
    kind: "read",
    description:
      "List the built-in skill catalog: platform-curated skills not yet in the workspace library, each with its declared toolsets, ready to activate.",
    params: [
      {
        name: "workspace_slug",
        required: true,
        description: "The URL slug identifying the workspace.",
      },
    ],
    gotchas: [
      "Catalog entries are not workspace skills yet — activate one (activate_catalog_skill) to copy it into the library before it can be bound to boards.",
    ],
    examplePrompt:
      "Using the Backplane MCP, list the built-in skill catalog for <workspace>.",
    related: ["activate_catalog_skill", "list_skills"],
  },
  {
    name: "activate_catalog_skill",
    category: "skills",
    kind: "write",
    description:
      "Copy a catalog entry into the workspace library as a published v1. Idempotent — re-activation returns the existing copy untouched.",
    params: [
      {
        name: "workspace_slug",
        required: true,
        description: "The URL slug identifying the workspace.",
      },
      {
        name: "catalog_id",
        required: true,
        description: "The catalog entry id, from list_skill_catalog.",
      },
    ],
    gotchas: [
      "Human sessions only: the backend rejects runner-bound callers (API keys linked to a runner identity) with a 403 — activation is a curation decision reserved for people.",
    ],
    examplePrompt:
      "Using the Backplane MCP, activate the tdd-discipline catalog skill into <workspace> and bind it to the <board> board.",
    related: ["list_skill_catalog", "set_skill_binding", "list_skills"],
  },
];
