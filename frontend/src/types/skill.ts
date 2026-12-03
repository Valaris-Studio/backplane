// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

export type SkillVersionStatus =
  | "draft"
  | "proposed"
  | "published"
  | "rejected"
  | "archived";

export interface Skill {
  id: string;
  slug: string;
  name: string;
  description: string;
  latest_published_version: number | null;
  // null for workspace-native skills, "catalog:{catalog_id}@{catalog_version}"
  // when written by catalog activation.
  origin: string | null;
  updated_at: string;
  // Soft-archive is skill-level: versions keep their own statuses untouched.
  archived_at: string | null;
  // Toolset ids from the resolving version's SKILL.md frontmatter — the hand
  // the skill was written for. Declarative: it never scopes a client listing.
  toolsets: string[];
  // Both optional: a backend from before the list carried them sends neither,
  // and the row then shows only what the other fields can prove.
  latest_version_status?: SkillVersionStatus;
  has_pending_proposal?: boolean;
}

// Optional on purpose: a payload from before the field existed must render
// as "no declared hand", not throw.
export function hasToolsets(skill: { toolsets?: string[] }): boolean {
  return (skill.toolsets ?? []).length > 0;
}

export interface SkillVersionMeta {
  version: number;
  status: SkillVersionStatus;
  content_hash: string;
  created_at: string;
}

export interface SkillVersionProvenance {
  user_name: string | null;
  agent_name: string | null;
  authentication_method: string | null;
  restored_from_version: number | null;
}

/** One row of a skill's version history: the version plus who made it and why. */
export interface SkillVersionHistoryEntry extends SkillVersionMeta {
  base_version: number | null;
  reason: string | null;
  // Null for versions written before provenance was recorded.
  provenance: SkillVersionProvenance | null;
  // Null in listings: the lint reads file bodies, which a listing never loads.
  lint_warnings: string[] | null;
}

export interface SkillVersionPage {
  items: SkillVersionHistoryEntry[];
  // Cursor for the next (older) page; null on the last one.
  next_before_version: number | null;
}

export interface SkillFileDiff {
  path: string;
  change: "added" | "modified" | "deleted";
  before: string | null;
  after: string | null;
  // Null on the side where the file does not exist.
  before_executable: boolean | null;
  after_executable: boolean | null;
  // A binary entry carries no text: `before` and `after` are null and each
  // side is described by its digest and size instead.
  binary?: boolean;
  before_sha256?: string | null;
  after_sha256?: string | null;
  before_size?: number | null;
  after_size?: number | null;
}

export interface SkillDiff {
  from_version: number;
  to_version: number;
  files: SkillFileDiff[];
}

export interface SkillDetail extends Skill {
  versions: SkillVersionMeta[];
  // Tools the playbook names outside its declared toolsets (backend lint).
  lint_warnings: string[];
  // Both optional: a backend from before imports sends neither. Null for a
  // skill that was never imported, and for a check nobody has run.
  source?: SkillImportedSource | null;
  upstream_check?: SkillUpstreamCheck | null;
}

/** Where an imported skill came from: the provenance of its newest imported
 * version. */
export interface SkillImportedSource {
  // owner/repo
  source: string;
  // The tree at the imported commit, folder included.
  source_url: string;
  // Null when the import followed the default branch.
  ref: string | null;
  ref_kind: "default_branch" | "named_ref" | "commit";
  commit: string;
  // The path of SKILL.md in the repository, not of its folder.
  skill_path: string;
  tree_sha: string;
  imported_at: string;
  incomplete: boolean;
  excluded: SkillImportExcludedFile[];
  version: number;
}

export type SkillUpstreamGoneReason =
  | "source_not_found_or_private"
  | "source_ref_not_found"
  | "skill_not_found_at_path";

/** One comparison of an imported skill with its source, stored on the skill
 * so every reader sees the last answer. */
export interface SkillUpstreamCheck {
  result: "up_to_date" | "update_available" | "source_gone";
  checked_at: string;
  checked_by: { user_id: string; user_name: string };
  imported: { commit: string; tree_sha: string; version: number };
  // Null when the source is gone.
  upstream: { commit: string; tree_sha: string } | null;
  gone_reason: SkillUpstreamGoneReason | null;
  // Where the skill may have moved to, nearest first.
  candidates: string[];
}

export interface SkillFile {
  path: string;
  // Null for a binary file: version reads return its manifest, never its bytes.
  content: string | null;
  // Optional on purpose: a payload from before binary files existed carries
  // only path and content, and must read as a plain text file.
  binary?: boolean;
  sha256?: string;
  size?: number;
  executable?: boolean;
}

export type SkillBinaryFile = SkillFile & {
  binary: true;
  sha256: string;
  size: number;
};

// The backend always sends the digest and size of a file it marks binary.
export function isBinarySkillFile(file: SkillFile): file is SkillBinaryFile {
  return file.binary === true;
}

export interface SkillTextFileInput {
  path: string;
  content: string;
  executable?: boolean;
}

/** Points at bytes the workspace already stores, by digest. */
export interface SkillBinaryFileReference {
  path: string;
  sha256: string;
  binary: true;
  executable?: boolean;
}

export type SkillFileInput = SkillTextFileInput | SkillBinaryFileReference;

export interface SkillVersionDetail {
  version: number;
  status: SkillVersionStatus;
  content_hash: string;
  files: SkillFile[];
  toolsets: string[];
}

export interface SkillListResponse {
  skills: Skill[];
  count: number;
}

export interface SkillCatalogEntry {
  catalog_id: string;
  catalog_version: number;
  name: string;
  description: string;
  toolsets: string[];
}

export interface SkillCatalogResponse {
  entries: SkillCatalogEntry[];
}

export interface SkillSourceHighlight {
  path: string;
  name: string;
  description: string;
}

/** A public repository the instance suggests importing skills from. Its
 * strings are instance content and are shown as sent, never translated. */
export interface SkillSource {
  id: string;
  // Exactly what an import request takes as its source: "owner/repo".
  source: string;
  ref: string | null;
  name: string;
  publisher: string;
  description: string;
  url: string;
  license_spdx: string | null;
  tags: string[];
  skills_count?: number | null;
  highlights?: SkillSourceHighlight[];
  note?: string | null;
}

export interface SkillImportLimits {
  max_files: number;
  max_bundle_bytes: number;
  max_file_bytes: number;
}

export interface SkillSourcesResponse {
  import_enabled: boolean;
  // Absent on a backend from before the route reported them.
  limits?: SkillImportLimits;
  sources: SkillSource[];
}

export interface SkillImportRequest {
  // Empty when the person asked to import without naming a repository.
  source: string;
  ref: string | null;
  // Names one skill folder ("." at the repository root): the request is a
  // whole import, sent without listing the repository first.
  path?: string;
  exclude?: string[];
}

/** One skill folder a listing found. `name` and `description` are null for a
 * skill the listing did not read: past the described limit, or unreadable
 * (then `warning` says why). */
export interface SkillImportCandidate {
  // "." for a skill at the top of the repository.
  path: string;
  name: string | null;
  description: string | null;
  files: number;
  bytes: number;
  warning: string | null;
}

export interface SkillImportListing {
  commit: string;
  candidates: SkillImportCandidate[];
  // Larger than `candidates.length` when the listing was cut short.
  candidates_total: number;
}

export interface SkillImportExcludedFile {
  path: string;
  size: number;
  reason: "over_file_limit" | "excluded_by_caller";
  role: "icon" | "content";
}

export interface SkillImportReceipt {
  // "unchanged": the workspace already holds this exact tree, nothing landed.
  status: "created" | "new_version" | "unchanged";
  skill: { slug: string; name: string };
  version: number;
  commit: string;
  tree_sha: string;
  files: number;
  bytes: number;
  binary_files: number;
  incomplete: boolean;
  excluded: SkillImportExcludedFile[];
  license: {
    declared: string | null;
    files: string[];
    repo_spdx: string | null;
  };
  warnings: string[];
  // Both lists are samples: the totals count what the skill really holds.
  outbound_urls: string[];
  outbound_urls_total: number;
  shell_commands: string[];
  shell_commands_total: number;
  diff_from_version: number | null;
}

export type SkillImportAnswer = SkillImportListing | SkillImportReceipt;

export function isSkillImportReceipt(
  answer: SkillImportAnswer,
): answer is SkillImportReceipt {
  return "status" in answer;
}

export interface BoardSkillBinding {
  skill_id: string;
  slug: string;
  name: string;
  description: string;
  version: number;
  content_hash: string;
  enabled: boolean;
  pinned_version: number | null;
  role: string | null;
  toolsets: string[];
  // Declared toolsets the board's loop grant cannot cover.
  uncovered_toolsets: string[];
}

export interface BoardSkillBindingList {
  skills: BoardSkillBinding[];
}

/** One RAW binding row: what an operator configured, not what a runner would
 * materialize. `resolved_version` is the version the effective set would use,
 * null when the skill has nothing published and nothing pinned. */
export interface BoardSkillBindingRow {
  skill_id: string;
  slug: string;
  name: string;
  enabled: boolean;
  pinned_version: number | null;
  role: string | null;
  resolved_version: number | null;
  toolsets: string[];
  uncovered_toolsets: string[];
}

export interface BoardSkillBindingRowList {
  bindings: BoardSkillBindingRow[];
}

export interface SkillBindingUpdate {
  enabled: boolean;
  pinned_version?: number | null;
  role?: string | null;
}
