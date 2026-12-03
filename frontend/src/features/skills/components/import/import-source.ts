// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

/** What the person named: a whole repository to list, or a link that already
 * points at one skill folder and so imports without a listing. */
export type ParsedImportSource =
  | { kind: "repository"; repository: string; ref: string | null }
  | {
      kind: "single-skill";
      repository: string;
      ref: string;
      skillFolderName: string;
    };

// owner/repo with an optional @ref. The backend owns the real grammar; this
// only keeps text that cannot be a repository from spending a budget unit.
const SHORTHAND_PATTERN = /^([\w.-]+\/[\w.-]+)(?:@(\S+))?$/;
const GITHUB_HOSTS = ["github.com", "www.github.com"];
const SKILL_MANIFEST = "SKILL.md";

function parseGithubLink(text: string): ParsedImportSource | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  // `new URL` drops a bare trailing "?" or "#", so the raw text is checked too.
  if (
    url.protocol !== "https:" ||
    !GITHUB_HOSTS.includes(url.host.toLowerCase()) ||
    /[?#]/.test(text)
  ) {
    return null;
  }

  const segments = url.pathname.split("/").filter((segment) => segment !== "");
  const [owner, repo, view, ref, ...folders] = segments;
  if (!owner || !repo) return null;
  const repository = owner + "/" + repo;

  if (view === undefined) return { kind: "repository", repository, ref: null };
  if (!ref) return null;
  if (view === "tree") {
    return folders.length === 0
      ? { kind: "repository", repository, ref }
      : {
          kind: "single-skill",
          repository,
          ref,
          skillFolderName: folders.at(-1) ?? repo,
        };
  }
  if (view === "blob" && folders.at(-1) === SKILL_MANIFEST) {
    return {
      kind: "single-skill",
      repository,
      ref,
      skillFolderName: folders.at(-2) ?? repo,
    };
  }
  return null;
}

export function parseImportSource(rawText: string): ParsedImportSource | null {
  const text = rawText.trim();
  if (text.includes("://")) return parseGithubLink(text);
  const shorthand = SHORTHAND_PATTERN.exec(text);
  if (!shorthand?.[1]) return null;
  return {
    kind: "repository",
    repository: shorthand[1],
    ref: shorthand[2] ?? null,
  };
}

/** The text that names a suggested or handed-in source in the paste box. */
export function importSourceText(source: string, ref: string | null) {
  return ref ? source + "@" + ref : source;
}
