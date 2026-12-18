// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { StatusLabel, type LampKind } from "@/components/signal";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import { resolveApiErrorMessage } from "@/lib/localized-errors";
import type { SkillVersionHistoryEntry, SkillVersionStatus } from "@/types/skill";
import {
  skillVersionExportUrl,
  usePublishSkillVersion,
  useRestoreSkillVersion,
  useSkillVersionHistory,
} from "../api/use-skills";
import { RestoreSkillVersionDialog } from "./RestoreSkillVersionDialog";
import { SkillVersionDiff } from "./SkillVersionDiff";

// Every browser sign-in tier (session, IAP, proxy) reads as "Signed in"; only
// an API key is a different kind of credential to the person reading history.
const API_KEY_AUTHENTICATION = "api_key";

// Only a proposal waits on a person; every other version state is history, in ink.
const VERSION_STATUS_LAMP: Record<SkillVersionStatus, LampKind> = {
  published: "done",
  proposed: "waiting",
  draft: "idle",
  rejected: "idle",
  archived: "idle",
};

function authenticationMethodKey(method: string | null | undefined) {
  if (!method) return null;
  return method === API_KEY_AUTHENTICATION
    ? "skills.history.method.apiKey"
    : "skills.history.method.signedIn";
}

interface SkillHistoryPanelProps {
  slug: string;
  skillSlug: string;
  latestPublishedVersion: number | null;
  canWriteSkills: boolean;
}

/** Every version of one skill, newest first: who made it, how and why, what
 * it changed, and the two per-version writes (publish a draft, restore an
 * older published version). Reading is open; writes follow `canWriteSkills`. */
export function SkillHistoryPanel({
  slug,
  skillSlug,
  latestPublishedVersion,
  canWriteSkills,
}: SkillHistoryPanelProps) {
  const { t, i18n } = useTranslation();
  const diffId = useId();
  const historyQuery = useSkillVersionHistory(slug, skillSlug);
  const publishVersion = usePublishSkillVersion(slug);
  const restoreVersion = useRestoreSkillVersion(slug);
  const [diffedVersion, setDiffedVersion] = useState<number | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<number | null>(null);

  const versions = historyQuery.data?.pages.flatMap((page) => page.items) ?? [];

  // The version a diff compares with is the one before it in the history:
  // discarded numbers are never handed out again, and a slug whose only
  // draft was discarded is taken over at the next number. Past the last
  // loaded page it can only be guessed as the number before.
  function versionBefore(index: number): number | null {
    const olderLoaded = versions[index + 1];
    if (olderLoaded) return olderLoaded.version;
    const guessed = versions[index]!.version - 1;
    return historyQuery.hasNextPage && guessed >= 1 ? guessed : null;
  }

  function canRestore(version: SkillVersionHistoryEntry) {
    return (
      canWriteSkills &&
      version.status === "published" &&
      latestPublishedVersion !== null &&
      version.version < latestPublishedVersion
    );
  }

  function openRestoreDialog(version: number) {
    // Clears the previous attempt's error and "already current" outcome.
    restoreVersion.reset();
    setRestoreTarget(version);
  }

  function confirmRestore(reason: string | undefined) {
    if (restoreTarget === null || restoreVersion.isPending) return;
    restoreVersion.mutate(
      { skillSlug, version: restoreTarget, reason },
      { onSuccess: () => setRestoreTarget(null) },
    );
  }

  // A 200 from restore: the latest published version already carries this
  // content, so nothing was written. Not an error, and not a new version.
  const alreadyCurrentVersion =
    restoreVersion.data && !restoreVersion.data.restored
      ? restoreVersion.variables.version
      : null;

  return (
    <section className="space-y-2 border-t border-border pt-4">
      <h3 className="font-display text-section font-semibold text-foreground">
        {t("skills.history.title")}
      </h3>
      {publishVersion.isError && (
        <p role="alert" className="text-body text-destructive">
          {resolveApiErrorMessage(publishVersion.error, t, i18n)}
        </p>
      )}
      {alreadyCurrentVersion !== null && (
        <p role="status" className="text-body text-muted-foreground">
          {t("skills.history.restore.alreadyCurrent", {
            version: alreadyCurrentVersion,
          })}
        </p>
      )}

      {historyQuery.isLoading ? (
        <Skeleton className="h-10 w-full" />
      ) : historyQuery.isError ? (
        <p role="alert" className="text-body text-destructive">
          {t("skills.history.loadError")}
        </p>
      ) : versions.length === 0 ? (
        <p className="text-body text-muted-foreground">
          {t("skills.history.empty")}
        </p>
      ) : (
        <ol className="divide-y divide-border">
          {versions.map((version, index) => {
            const isDiffOpen = diffedVersion === version.version;
            const methodKey = authenticationMethodKey(
              version.provenance?.authentication_method,
            );
            const restoredFromVersion =
              version.provenance?.restored_from_version ?? null;
            return (
              <li
                key={version.version}
                data-testid={`skill-version-row-${version.version}`}
                className="space-y-1.5 py-2.5 text-body"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground">
                    {t("skills.history.versionLabel", {
                      version: version.version,
                    })}
                  </span>
                  <StatusLabel
                    kind={VERSION_STATUS_LAMP[version.status] ?? "idle"}
                    className="text-small"
                  >
                    {t(`skills.status.${version.status}`, {
                      defaultValue: version.status,
                    })}
                  </StatusLabel>
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-expanded={isDiffOpen}
                      aria-controls={isDiffOpen ? diffId : undefined}
                      onClick={() =>
                        setDiffedVersion(isDiffOpen ? null : version.version)
                      }
                    >
                      {t("skills.history.viewChanges")}
                    </Button>
                    <a
                      href={skillVersionExportUrl(
                        slug,
                        skillSlug,
                        version.version,
                      )}
                      download
                      aria-label={t("skills.export.downloadZipLabel", {
                        version: version.version,
                      })}
                      className={buttonVariants({
                        variant: "ghost",
                        size: "sm",
                      })}
                    >
                      {t("skills.export.downloadZip")}
                    </a>
                    {canWriteSkills && version.status === "draft" && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={publishVersion.isPending}
                        onClick={() =>
                          publishVersion.mutate({
                            skillSlug,
                            version: version.version,
                          })
                        }
                      >
                        {t("skills.authoring.publish")}
                      </Button>
                    )}
                    {canRestore(version) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openRestoreDialog(version.version)}
                      >
                        {t("skills.history.restore.action")}
                      </Button>
                    )}
                  </div>
                </div>
                <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  <span>
                    {version.provenance?.user_name ??
                      version.provenance?.agent_name ??
                      t("skills.history.unknownActor")}
                  </span>
                  {methodKey && <span>{t(methodKey)}</span>}
                  <time dateTime={version.created_at} title={formatExactDateTime(version.created_at)}>
                    {formatWhen(version.created_at)}
                    <span className="sr-only"> ({formatExactDateTime(version.created_at)})</span>
                  </time>
                  {restoredFromVersion !== null && (
                    <span>
                      {t("skills.history.restoredFrom", {
                        version: restoredFromVersion,
                      })}
                    </span>
                  )}
                </p>
                {version.reason && (
                  <p className="text-body text-foreground">{version.reason}</p>
                )}
                {isDiffOpen && (
                  <SkillVersionDiff
                    id={diffId}
                    slug={slug}
                    skillSlug={skillSlug}
                    version={version.version}
                    previousVersion={versionBefore(index)}
                  />
                )}
              </li>
            );
          })}
        </ol>
      )}

      {historyQuery.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={historyQuery.isFetchingNextPage}
          onClick={() => historyQuery.fetchNextPage()}
        >
          {t("skills.history.loadMore")}
        </Button>
      )}

      {restoreTarget !== null && (
        <RestoreSkillVersionDialog
          version={restoreTarget}
          isPending={restoreVersion.isPending}
          errorMessage={
            restoreVersion.isError
              ? resolveApiErrorMessage(restoreVersion.error, t, i18n)
              : null
          }
          onConfirm={confirmRestore}
          onClose={() => setRestoreTarget(null)}
        />
      )}
    </section>
  );
}
