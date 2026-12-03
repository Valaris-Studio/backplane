// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { i18n, TFunction } from "i18next";
import { isApiError } from "@/lib/api-error";
import { formatRelativeTime, formatTime } from "@/lib/format";
import { resolveApiErrorMessage } from "@/lib/localized-errors";
import type {
  SkillImportedSource,
  SkillImportRequest,
  SkillUpstreamCheck,
} from "@/types/skill";

export const COMMIT_SHORT_LENGTH = 7;
const SKILL_MANIFEST = "SKILL.md";
const REPOSITORY_ROOT = ".";

export type SkillOriginKind = "github" | "catalog";

export function originKindOf(origin: string | null): SkillOriginKind | null {
  if (origin?.startsWith("github:")) return "github";
  if (origin?.startsWith("catalog:")) return "catalog";
  return null;
}

/** owner/repo out of a "github:{owner}/{repo}/{folder}" origin. */
export function originRepository(origin: string): string {
  return origin.slice("github:".length).split("/").slice(0, 2).join("/");
}

export function shortCommit(commit: string) {
  return commit.slice(0, COMMIT_SHORT_LENGTH);
}

/** The folder that holds SKILL.md: "." at the repository root. */
export function skillFolderOf(skillPath: string): string {
  const folder = skillPath.slice(0, -SKILL_MANIFEST.length).replace(/\/$/, "");
  return folder === "" ? REPOSITORY_ROOT : folder;
}

export function isRepositoryRoot(folder: string) {
  return folder === REPOSITORY_ROOT;
}

/** The import that lands the source's current state as the next draft:
 * same folder, same branch or tag, and the files the person chose to leave
 * out last time. Files left out for being too large are not named: the
 * server decides those again. */
export function updateImportRequest(
  source: SkillImportedSource,
): SkillImportRequest {
  const leftOutByChoice = source.excluded
    .filter((file) => file.reason === "excluded_by_caller")
    .map((file) => file.path);
  return {
    source: source.source,
    ref: source.ref,
    path: skillFolderOf(source.skill_path),
    ...(leftOutByChoice.length > 0 ? { exclude: leftOutByChoice } : {}),
  };
}

export function compareUrl(repository: string, check: SkillUpstreamCheck) {
  return (
    "https://github.com/" +
    repository +
    "/compare/" +
    check.imported.commit +
    "..." +
    (check.upstream?.commit ?? "")
  );
}

const SECONDS_PER_UNIT: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 60 * 60],
  ["month", 30 * 24 * 60 * 60],
  ["week", 7 * 24 * 60 * 60],
  ["day", 24 * 60 * 60],
  ["hour", 60 * 60],
  ["minute", 60],
];

/** "5 minutes ago", in whole units, so a re-render within the same minute
 * never changes the words. Under a minute it is `justNow`. */
export function timeAgo(isoDate: string, justNow: string): string {
  const elapsedSeconds = (Date.now() - new Date(isoDate).getTime()) / 1000;
  for (const [unit, unitSeconds] of SECONDS_PER_UNIT) {
    if (elapsedSeconds >= unitSeconds) {
      return formatRelativeTime(-Math.floor(elapsedSeconds / unitSeconds), unit);
    }
  }
  return justNow;
}

export type UpstreamCheckFailureView =
  // Checking cannot work for this skill or person: no button is offered.
  | { kind: "blocked"; message: string }
  // The check may be pressed again from `retryFrom` (epoch ms; 0 is now).
  | { kind: "retry"; message: string; retryFrom: number };

const RETRY_NOW = 0;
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

function positiveNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

export function describeUpstreamCheckFailure(
  error: unknown,
  failedAt: number,
  t: TFunction,
  i18nInstance: i18n,
): UpstreamCheckFailureView {
  const importCopy = (key: string, values?: Record<string, unknown>) =>
    t("skills.import.errors." + key, values);

  // Status 0 is the API client's mark for a request that never got an answer.
  if (!isApiError(error) || error.status === 0) {
    return { kind: "retry", message: importCopy("network"), retryFrom: RETRY_NOW };
  }

  const context = contextOf(error);
  switch (error.errorCode) {
    case "fixed_commit":
      return { kind: "blocked", message: t("skills.update.fixedCommit") };
    case "skill_archived":
      return { kind: "blocked", message: t("skills.update.archived") };
    case "skills_import_disabled":
      return { kind: "blocked", message: importCopy("disabled") };
    case "import_rate_limited": {
      const waitSeconds = positiveNumber(context.retry_after_seconds);
      if (waitSeconds === null) {
        return {
          kind: "retry",
          message: importCopy("importRateLimitedNoTime"),
          retryFrom: failedAt + UNSTATED_BUDGET_WAIT_MS,
        };
      }
      const duration =
        waitSeconds < SECONDS_PER_MINUTE
          ? importCopy("seconds", { count: Math.ceil(waitSeconds) })
          : importCopy("minutes", {
              count: Math.round(waitSeconds / SECONDS_PER_MINUTE),
            });
      return {
        kind: "retry",
        message: importCopy("importRateLimited", { duration }),
        retryFrom: failedAt + waitSeconds * 1000,
      };
    }
    case "source_rate_limited": {
      const resetAtSeconds = positiveNumber(context.reset_at);
      if (resetAtSeconds === null) {
        return {
          kind: "retry",
          message: importCopy("sourceRateLimited"),
          retryFrom: RETRY_NOW,
        };
      }
      const resetAtMs = resetAtSeconds * 1000;
      return {
        kind: "retry",
        message: importCopy("sourceRateLimitedAt", {
          time: formatTime(resetAtMs, { hour: "2-digit", minute: "2-digit" }),
        }),
        retryFrom: resetAtMs,
      };
    }
    case "source_timeout":
      return { kind: "retry", message: t("skills.update.timeout"), retryFrom: RETRY_NOW };
    case "source_unavailable":
      return {
        kind: "retry",
        message: t("skills.update.unavailable"),
        retryFrom: RETRY_NOW,
      };
  }
  if (error.status === 403) {
    return { kind: "blocked", message: importCopy("noRights") };
  }
  return {
    kind: "retry",
    // A refusal the catalog has no copy for is still worded for people.
    message: resolveApiErrorMessage(error, t, i18nInstance, {
      detailWhenUncatalogued: error.status < 500,
    }),
    retryFrom: RETRY_NOW,
  };
}
