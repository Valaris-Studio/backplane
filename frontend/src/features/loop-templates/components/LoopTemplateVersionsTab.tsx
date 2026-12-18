// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import {
  Figure,
  Lamp,
  Row,
  RowList,
  SectionHeading,
  StatusLabel,
} from "@/components/signal";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LineDiff } from "@/components/shared/LineDiff";
import { TemplateWhen } from "./TemplateWhen";
import { loopTemplateKeys } from "@/lib/query-keys";
import { useWorkspaceAdmin } from "@/hooks/useWorkspaceAdmin";
import {
  useLoopTemplateDraftHalf,
  useLoopTemplatePublished,
  useLoopTemplateVersions,
} from "../hooks/useLoopTemplateDetail";
import { restoreLoopTemplateVersion } from "../api/loop-templates";
import { readPrompt } from "../lib/draft-content";

/**
 * Structural counts a prose line diff cannot show: adding a slot changes one
 * JSON line, which reads as a trivial edit next to a reworded paragraph even
 * though it is the change that breaks a bound board.
 */
function countOf(content: Record<string, unknown> | undefined, key: string): number {
  const value = content?.[key];
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === "object") return Object.keys(value).length;
  return 0;
}

export function LoopTemplateVersionsTab({
  slug,
  templateRef,
}: {
  slug: string;
  templateRef: string;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { isAdmin } = useWorkspaceAdmin(slug);

  const versionsQuery = useLoopTemplateVersions(slug, templateRef);
  const draftQuery = useLoopTemplateDraftHalf(slug, templateRef);
  const publishedQuery = useLoopTemplatePublished(slug, templateRef);

  const [pendingVersion, setPendingVersion] = useState<number | null>(null);

  const draftDetail = draftQuery.data;
  const publishedDetail = publishedQuery.data;
  const isSystem = !!draftDetail?.is_system;
  // System templates are code-defined: there is no row to stage a draft into,
  // so restore is not merely hidden by role — it does not apply at all.
  const canRestore = isAdmin && !isSystem;

  const restore = useMutation({
    mutationFn: (version: number) =>
      restoreLoopTemplateVersion(slug, templateRef, version),
    onSuccess: () => {
      // The restore replaced the draft server-side; every cached view of this
      // template is now stale, including the published half's sibling entry.
      queryClient.invalidateQueries({ queryKey: loopTemplateKeys.all(slug) });
      setPendingVersion(null);
    },
  });

  const draftContent = draftDetail?.content as Record<string, unknown> | undefined;
  const publishedContent = publishedDetail?.content as
    | Record<string, unknown>
    | undefined;

  const summary = useMemo(
    () =>
      (["slots", "rails_defaults", "tools"] as const).map((key) => ({
        key,
        before: countOf(publishedContent, key),
        after: countOf(draftContent, key),
      })),
    [publishedContent, draftContent],
  );

  const versions = versionsQuery.data ?? [];
  const loading =
    versionsQuery.isLoading || draftQuery.isLoading || publishedQuery.isLoading;

  if (loading) {
    return (
      <SkeletonRegion className="grid gap-[8px]">
        <div data-testid="loop-template-versions-loading" className="grid gap-[8px]">
          <Skeleton className="h-[24px] w-[12rem]" />
          <Skeleton className="h-[52px] w-full" />
          <Skeleton className="h-[52px] w-full" />
        </div>
      </SkeletonRegion>
    );
  }

  if (versionsQuery.isError) {
    return (
      <p role="alert" className="text-body text-failure">
        {t("loopTemplates.versions.loadFailed")}
      </p>
    );
  }

  return (
    <div className="grid gap-[32px]">
      <section aria-labelledby="loop-template-versions-title" className="grid gap-[8px]">
        <SectionHeading
          id="loop-template-versions-title"
          title={t("loopTemplates.versions.title")}
          count={versions.length || undefined}
        />
        <p className="max-w-[70ch] text-small text-ink-2">
          {t("loopTemplates.versions.description")}
        </p>

        {versions.length === 0 ? (
          isSystem ? (
            <p
              data-testid="loop-template-versions-system"
              className="py-[10px] text-body text-ink-2"
            >
              {t("loopTemplates.versions.systemEmpty")}
            </p>
          ) : (
            <p
              data-testid="loop-template-versions-empty"
              className="py-[10px] text-body text-ink-2"
            >
              {t("loopTemplates.versions.empty")}
            </p>
          )
        ) : (
          <RowList aria-labelledby="loop-template-versions-title" className="border-t border-border">
            {versions.map((entry) => (
              <Row
                key={entry.version}
                data-testid={`loop-template-version-${entry.version}`}
                className="grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[18px] py-[10px]"
              >
                <div className="grid min-w-0 gap-y-[2px]">
                  <div className="flex flex-wrap items-baseline gap-x-[12px] gap-y-[2px]">
                    <Figure className="text-figure font-bold text-foreground">
                      {t("loopTemplates.versions.versionLabel", {
                        version: entry.version,
                      })}
                    </Figure>
                    {entry.version === draftDetail?.version && (
                      <span
                        data-testid={`loop-template-version-current-${entry.version}`}
                        className="text-small"
                      >
                        <StatusLabel kind="done">{t("loopTemplates.versions.current")}</StatusLabel>
                      </span>
                    )}
                    <span className="text-small text-ink-2">
                      <TemplateWhen
                        at={entry.published_at}
                        phrase={(when) => t("loopTemplates.versions.publishedAt", { when })}
                      />
                    </span>
                  </div>
                  <p className="break-words text-body text-foreground">
                    {entry.note || (
                      <span className="text-ink-2">
                        {t("loopTemplates.versions.noteEmpty")}
                      </span>
                    )}
                  </p>
                </div>

                {canRestore && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={t("loopTemplates.versions.restoreNamed", {
                      version: entry.version,
                    })}
                    data-testid={`loop-template-version-restore-${entry.version}`}
                    onClick={() => setPendingVersion(entry.version)}
                  >
                    <RotateCcw aria-hidden="true" />
                    <span className="max-sm:sr-only">{t("loopTemplates.versions.restore")}</span>
                  </Button>
                )}
              </Row>
            ))}
          </RowList>
        )}
      </section>

      <section aria-labelledby="loop-template-versions-compare" className="grid gap-[12px]">
        <div className="grid gap-[8px]">
          <SectionHeading
            id="loop-template-versions-compare"
            title={t("loopTemplates.versions.compareTitle")}
          />
          <p className="max-w-[70ch] text-small text-ink-2">
            {t("loopTemplates.versions.compareDescription")}
          </p>
        </div>

        <p
          data-testid="loop-template-version-summary"
          className="flex flex-wrap gap-x-[18px] gap-y-[4px] text-small"
        >
          {summary.map(({ key, before, after }) => (
            <span
              key={key}
              className={before === after ? "text-ink-2" : "font-semibold text-foreground"}
            >
              {t(
                key === "slots"
                  ? "loopTemplates.versions.summarySlots"
                  : key === "rails_defaults"
                    ? "loopTemplates.versions.summaryRails"
                    : "loopTemplates.versions.summaryTools",
                { before, after },
              )}
            </span>
          ))}
        </p>

        {(["system_prompt", "loop_prompt"] as const).map((key) => (
          <div key={key} className="grid gap-[6px]">
            <h3 className="text-small font-semibold text-ink-2">
              {t(
                key === "system_prompt"
                  ? "loopTemplates.versions.systemPrompt"
                  : "loopTemplates.versions.loopPrompt",
              )}
            </h3>
            <LineDiff
              before={readPrompt(publishedContent, key)}
              after={readPrompt(draftContent, key)}
            />
          </div>
        ))}
      </section>

      <Dialog
        open={pendingVersion !== null}
        onOpenChange={(open) => {
          if (!open) setPendingVersion(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("loopTemplates.versions.restoreTitle", {
                version: pendingVersion ?? 0,
              })}
            </DialogTitle>
            <DialogDescription>
              {t("loopTemplates.versions.restoreDescription", {
                version: pendingVersion ?? 0,
              })}
            </DialogDescription>
          </DialogHeader>

          {draftDetail?.has_unpublished_changes && (
            <p
              data-testid="loop-template-version-restore-warning"
              className="flex items-start gap-[8px] text-body text-waiting"
            >
              <Lamp kind="waiting" className="mt-[5px]" />
              {t("loopTemplates.versions.restoreDiscardWarning")}
            </p>
          )}

          {restore.isError && (
            <p
              role="alert"
              data-testid="loop-template-version-restore-error"
              className="flex items-start gap-[8px] text-body text-failure"
            >
              <Lamp kind="failure" className="mt-[5px]" />
              {t("loopTemplates.versions.restoreFailed")}
            </p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPendingVersion(null)}
            >
              {t("loopTemplates.versions.cancel")}
            </Button>
            <Button
              type="button"
              data-testid="loop-template-version-restore-confirm"
              disabled={restore.isPending}
              onClick={() => {
                if (pendingVersion !== null) restore.mutate(pendingVersion);
              }}
            >
              {t("loopTemplates.versions.restoreConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
