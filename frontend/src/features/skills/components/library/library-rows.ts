// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  Skill,
  SkillCatalogEntry,
  SkillImportRequest,
  SkillSource,
} from "@/types/skill";

export type LibraryRow =
  | { kind: "skill"; key: string; skill: Skill }
  | {
      kind: "catalog";
      key: string;
      entry: SkillCatalogEntry;
      activatedCopy: Skill | null;
    }
  | {
      kind: "source";
      key: string;
      source: SkillSource;
      // Set when the query reached the source only through a skill it holds.
      matchedHighlightName: string | null;
    }
  | {
      kind: "repository";
      key: string;
      typedSource: string;
      request: SkillImportRequest;
    };

export type LibrarySectionId =
  | "workspace"
  | "catalog"
  | "sources"
  | "repository";

export interface LibrarySection {
  id: LibrarySectionId;
  /** Every row the query leaves in the section. */
  matches: LibraryRow[];
  /** The rows listed right now: a prefix of the matches until expanded. */
  rows: LibraryRow[];
}

export const COLLAPSED_SECTION_ROWS = 3;

function normalize(text: string) {
  return text.trim().toLowerCase();
}

function anyIncludes(haystacks: (string | undefined)[], query: string) {
  return haystacks.some((text) => text?.toLowerCase().includes(query));
}

// A catalog entry is activated when a workspace skill copied its slug or
// carries its "catalog:{id}@{version}" origin. The "@" delimiter keeps
// "catalog:foo-extended@1" from marking entry "foo".
export function findActivatedCopy(skills: Skill[], catalogId: string) {
  return (
    skills.find(
      (skill) =>
        skill.slug === catalogId ||
        skill.origin?.startsWith("catalog:" + catalogId + "@"),
    ) ?? null
  );
}

export function matchSkills(skills: Skill[], rawQuery: string): LibraryRow[] {
  const query = normalize(rawQuery);
  return skills
    .filter(
      (skill) =>
        !query ||
        anyIncludes(
          [skill.name, skill.slug, skill.description, ...(skill.toolsets ?? [])],
          query,
        ),
    )
    .map((skill) => ({ kind: "skill", key: "skill-" + skill.slug, skill }));
}

export function matchCatalog(
  entries: SkillCatalogEntry[],
  skills: Skill[],
  rawQuery: string,
): LibraryRow[] {
  const query = normalize(rawQuery);
  return entries
    .filter(
      (entry) =>
        !query ||
        anyIncludes(
          [
            entry.name,
            entry.catalog_id,
            entry.description,
            ...(entry.toolsets ?? []),
          ],
          query,
        ),
    )
    .map((entry) => ({
      kind: "catalog",
      key: "catalog-" + entry.catalog_id,
      entry,
      activatedCopy: findActivatedCopy(skills, entry.catalog_id),
    }));
}

export function matchSources(
  sources: SkillSource[],
  rawQuery: string,
): LibraryRow[] {
  const query = normalize(rawQuery);
  const rows: LibraryRow[] = [];
  for (const source of sources) {
    const key = "source-" + source.id;
    const matchesItself =
      !query ||
      anyIncludes(
        [
          source.name,
          source.description,
          source.source,
          source.publisher,
          ...(source.tags ?? []),
        ],
        query,
      );
    if (matchesItself) {
      rows.push({ kind: "source", key, source, matchedHighlightName: null });
      continue;
    }
    const highlight = (source.highlights ?? []).find((skill) =>
      anyIncludes([skill.name, skill.description], query),
    );
    if (highlight) {
      rows.push({
        kind: "source",
        key,
        source,
        matchedHighlightName: highlight.name,
      });
    }
  }
  return rows;
}

// Same shapes the import route accepts (backend `parse_import_source`), so
// the library never offers to look in something the server would refuse.
const OWNER = "[A-Za-z0-9][A-Za-z0-9-]{0,38}";
const REPOSITORY = "[A-Za-z0-9._-]{1,100}";
const REF = "[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)*";
const OWNER_AND_REPOSITORY = new RegExp(
  "^(" + OWNER + "/" + REPOSITORY + ")(?:@(" + REF + "))?$",
);
const GITHUB_URL_PATH = new RegExp("^/" + OWNER + "/" + REPOSITORY + "(?:/.*)?$");

/** The import a search query names, or null when it is not a repository. */
export function parseRepositoryQuery(
  rawQuery: string,
): SkillImportRequest | null {
  const query = rawQuery.trim();
  if (query.includes("://")) {
    let url: URL;
    try {
      url = new URL(query);
    } catch {
      return null;
    }
    const isGithubRepository =
      url.protocol === "https:" &&
      url.host.toLowerCase() === "github.com" &&
      !url.username &&
      !url.search &&
      !url.hash &&
      GITHUB_URL_PATH.test(url.pathname);
    // A link keeps its own ref and path: the server reads them out of it.
    return isGithubRepository ? { source: query, ref: null } : null;
  }
  const match = OWNER_AND_REPOSITORY.exec(query);
  if (!match) return null;
  const repository = match[1]!.split("/")[1];
  if (repository === "." || repository === "..") return null;
  return { source: match[1]!, ref: match[2] ?? null };
}

export type SkillListStatus = "archived" | "proposed" | "draft" | "newDraft";

/** The one status a list row shows, or null for a plainly published skill. */
export function skillListStatus(skill: Skill): SkillListStatus | null {
  if (skill.archived_at) return "archived";
  if (skill.has_pending_proposal || skill.latest_version_status === "proposed") {
    return "proposed";
  }
  if (skill.latest_published_version === null) return "draft";
  if (skill.latest_version_status === "draft") return "newDraft";
  return null;
}

const FRONTMATTER_FENCE = "---";

/** SKILL.md without its leading YAML frontmatter, which is metadata for the
 * agent and reads as noise when rendered as Markdown. */
export function withoutFrontmatter(markdown: string) {
  const lines = markdown.split(/\r?\n/);
  if (lines[0]?.trim() !== FRONTMATTER_FENCE) return markdown;
  const closingFence = lines.findIndex(
    (line, index) => index > 0 && line.trim() === FRONTMATTER_FENCE,
  );
  // An unclosed fence is a horizontal rule, not frontmatter.
  if (closingFence === -1) return markdown;
  return lines
    .slice(closingFence + 1)
    .join("\n")
    .replace(/^\n+/, "");
}
