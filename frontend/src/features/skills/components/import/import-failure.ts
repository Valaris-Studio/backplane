// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { i18n, TFunction } from "i18next";
import { isApiError } from "@/lib/api-error";
import { formatBytes, formatNumber, formatTime } from "@/lib/format";
import { resolveApiErrorMessage } from "@/lib/localized-errors";
import type { ImportFailure } from "./use-skill-import-flow";

export interface LeaveOutCandidateFile {
  path: string;
  size: number;
}

/** When the same request may be sent again: a timestamp, or never. */
type RetryFrom = number | "never";
const RETRY_NOW = 0;

export type ImportFailureView =
  // The person may not import here at all: nothing else in the dialog works.
  | { kind: "blocked"; message: string }
  // The repository text itself was refused: fixing the text is the way on.
  | { kind: "source-refused"; message: string }
  | { kind: "notice"; message: string; retryFrom: RetryFrom }
  | { kind: "moved"; message: string; candidatePaths: string[] }
  | { kind: "slug"; message: string; suggestedSlug: string }
  | {
      kind: "over-limit";
      message: string;
      rule: "max_files" | "max_bundle_bytes";
      limit: number;
      // At most 50, the largest first when `bytesTotal` is known.
      files: LeaveOutCandidateFile[];
      // Both count every file the import would keep, listed or not.
      filesTotal: number;
      // Null from a backend that predates it: sizes cannot be added up then.
      bytesTotal: number | null;
    }
  // Files the person left out last time are gone from the source.
  | { kind: "exclude-gone"; message: string; unmatched: string[] }
  | {
      kind: "unimportable-paths";
      message: string;
      paths: string[];
      // "too-many": the server named only some of the files, so leaving
      // those out would fail again on the rest. "impossible": no import of
      // this skill can work around them.
      leaveOut: "offered" | "too-many" | "impossible";
    };

const SOURCE_REFUSAL_KEYS: Record<string, string> = {
  invalid_import_source: "invalidSource",
  unsupported_source_host: "unsupportedHost",
  source_not_found_or_private: "notFoundOrPrivate",
  commit_not_on_default_branch: "commitNotOnDefaultBranch",
  repository_too_large: "repositoryTooLarge",
};

// The per-person budget refills by the minute, so a refusal that names no
// wait is over within one.
const UNSTATED_BUDGET_WAIT_MS = 60_000;
const SECONDS_PER_MINUTE = 60;

function contextOf(error: unknown): Record<string, unknown> {
  const context = isApiError(error) ? error.context : null;
  return context !== null && typeof context === "object"
    ? (context as Record<string, unknown>)
    : {};
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function fileList(value: unknown): LeaveOutCandidateFile[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is LeaveOutCandidateFile =>
      item !== null &&
      typeof item === "object" &&
      typeof (item as LeaveOutCandidateFile).path === "string" &&
      typeof (item as LeaveOutCandidateFile).size === "number",
  );
}

function numberOr(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function describeImportFailure(
  failure: ImportFailure,
  t: TFunction,
  i18nInstance: i18n,
): ImportFailureView {
  const { request, error, failedAt } = failure;
  const copy = (key: string, values?: Record<string, unknown>) =>
    t("skills.import.errors." + key, values);

  // Status 0 is the API client's mark for a request that never got an answer.
  if (!isApiError(error) || error.status === 0) {
    return { kind: "notice", message: copy("network"), retryFrom: RETRY_NOW };
  }

  const code = error.errorCode ?? "";
  const context = contextOf(error);
  const source = request.repository;

  if (code === "skills_import_disabled") {
    return { kind: "blocked", message: copy("disabled") };
  }
  if (code === "forbidden" || error.status === 403) {
    return { kind: "blocked", message: copy("noRights") };
  }

  const sourceRefusalKey = SOURCE_REFUSAL_KEYS[code];
  if (sourceRefusalKey) {
    return {
      kind: "source-refused",
      message: copy(sourceRefusalKey, { source }),
    };
  }
  if (code === "source_ref_not_found") {
    return {
      kind: "source-refused",
      message: request.refName
        ? copy("refNotFound", { source, ref: request.refName })
        : copy("refNotFoundUnnamed", { source }),
    };
  }

  if (code === "source_rate_limited") {
    const resetAtMs = numberOr(context.reset_at, 0) * 1000;
    return resetAtMs > 0
      ? {
          kind: "notice",
          message: copy("sourceRateLimitedAt", {
            time: formatTime(resetAtMs, { hour: "2-digit", minute: "2-digit" }),
          }),
          retryFrom: resetAtMs,
        }
      : {
          kind: "notice",
          message: copy("sourceRateLimited"),
          retryFrom: RETRY_NOW,
        };
  }
  if (code === "import_rate_limited") {
    const waitSeconds = numberOr(context.retry_after_seconds, 0);
    if (waitSeconds <= 0) {
      return {
        kind: "notice",
        message: copy("importRateLimitedNoTime"),
        retryFrom: failedAt + UNSTATED_BUDGET_WAIT_MS,
      };
    }
    const duration =
      waitSeconds < SECONDS_PER_MINUTE
        ? copy("seconds", { count: Math.ceil(waitSeconds) })
        : copy("minutes", {
            count: Math.round(waitSeconds / SECONDS_PER_MINUTE),
          });
    return {
      kind: "notice",
      message: copy("importRateLimited", { duration }),
      retryFrom: failedAt + waitSeconds * 1000,
    };
  }
  if (code === "source_timeout") {
    return { kind: "notice", message: copy("timeout"), retryFrom: RETRY_NOW };
  }
  if (code === "source_unavailable") {
    return {
      kind: "notice",
      message: copy("unavailable"),
      retryFrom: RETRY_NOW,
    };
  }

  if (code === "skill_not_found_at_path") {
    const path = request.kind === "import" ? request.path : undefined;
    return {
      kind: "moved",
      message: path
        ? copy("notFoundAtPath", { path })
        : t("errors.skill_not_found_at_path"),
      candidatePaths: stringList(context.candidates),
    };
  }

  if (code === "slug_taken") {
    const takenSlug = request.kind === "import" ? request.slug : undefined;
    const fallbackSlug = takenSlug ? takenSlug + "-2" : "";
    return {
      kind: "slug",
      message: takenSlug
        ? copy("slugTaken", { slug: takenSlug })
        : copy("slugTakenUnnamed"),
      suggestedSlug:
        typeof context.suggested_slug === "string"
          ? context.suggested_slug
          : fallbackSlug,
    };
  }
  if (code === "slug_not_derivable") {
    return { kind: "slug", message: copy("slugNotDerivable"), suggestedSlug: "" };
  }

  if (code === "skill_bundle_over_limit") {
    const files = fileList(context.files);
    const limit = numberOr(context.limit, 0);
    const filesTotal = numberOr(context.files_total, files.length);
    const bytesTotal = numberOrNull(context.bytes_total);
    if (context.rule === "max_files" && files.length > 0) {
      return {
        kind: "over-limit",
        rule: "max_files",
        message: copy("tooManyFiles", {
          total: formatNumber(filesTotal),
          limit: formatNumber(limit),
        }),
        limit,
        files,
        filesTotal,
        bytesTotal,
      };
    }
    if (context.rule === "max_bundle_bytes" && files.length > 0) {
      return {
        kind: "over-limit",
        rule: "max_bundle_bytes",
        // The listed files are only some of the skill: their sum is not its
        // size.
        message:
          bytesTotal === null
            ? copy("tooLargeUnsized", { limit: formatBytes(limit) })
            : copy("tooLarge", {
                size: formatBytes(bytesTotal),
                limit: formatBytes(limit),
              }),
        limit,
        files,
        filesTotal,
        bytesTotal,
      };
    }
    return {
      kind: "notice",
      message:
        context.rule === "max_directory_files"
          ? copy("folderTooLarge", {
              total: formatNumber(filesTotal),
              limit: formatNumber(limit),
            })
          : t("errors.skill_bundle_over_limit"),
      retryFrom: "never",
    };
  }
  if (code === "payload_too_large") {
    return {
      kind: "notice",
      message: copy("manifestTooLarge"),
      retryFrom: "never",
    };
  }

  if (code === "unsupported_file_names" || code === "file_path_too_long") {
    const paths = stringList(context.paths);
    const namesEveryFile =
      numberOr(context.paths_total, paths.length) <= paths.length;
    return {
      kind: "unimportable-paths",
      message:
        code === "unsupported_file_names"
          ? copy("unsupportedNames")
          : copy("pathTooLong"),
      paths,
      leaveOut: namesEveryFile ? "offered" : "too-many",
    };
  }
  if (code === "unsupported_tree_entries") {
    return {
      kind: "unimportable-paths",
      message: copy("unsupportedEntries"),
      paths: stringList(context.paths),
      leaveOut: "impossible",
    };
  }

  if (code === "exclude_matches_no_file" && request.kind === "import") {
    const unmatched = stringList(context.unmatched);
    if (unmatched.length > 0) {
      return { kind: "exclude-gone", message: copy("excludeGone"), unmatched };
    }
  }
  // The same import lands as a new draft.
  if (code === "import_draft_discarded") {
    return {
      kind: "notice",
      message: t("errors.import_draft_discarded"),
      retryFrom: RETRY_NOW,
    };
  }

  if (code === "skill_archived" && request.kind === "import") {
    return {
      kind: "notice",
      message: copy("archived", { name: request.skillName }),
      retryFrom: "never",
    };
  }

  const refusedForGood = error.status < 500;
  return {
    kind: "notice",
    // Every bad SKILL.md shares the code "validation_error": the server's own
    // sentence is the only thing that says which rule was broken.
    message: resolveApiErrorMessage(error, t, i18nInstance, {
      preferDetail: code === "validation_error",
      detailWhenUncatalogued: refusedForGood,
    }),
    retryFrom: refusedForGood ? "never" : RETRY_NOW,
  };
}
