// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusLabel } from "@/components/signal";
import type { DraftConflict } from "../../hooks/useLifecycleDraft";

interface ConflictBannerProps {
  conflict: DraftConflict | null;
  onReload: () => void;
  onOverwrite: () => void;
  onDismiss: () => void;
}

// Surfaced when a save returns 409 (the pipeline changed elsewhere since load).
// The user's in-progress draft is preserved; they choose to reload-and-review
// (take theirs) or overwrite (keep mine, re-PATCH against the fresh version).
export function ConflictBanner({
  conflict,
  onReload,
  onOverwrite,
  onDismiss,
}: ConflictBannerProps) {
  const { t } = useTranslation();
  if (!conflict) return null;

  return (
    <div
      className="flex flex-wrap items-center gap-x-[14px] gap-y-[8px] rounded-[var(--radius-cap)] border border-control bg-surface-1 px-[14px] py-[10px] text-body"
      role="alert"
      data-testid="conflict-banner"
    >
      <StatusLabel kind="waiting">{t("pipelineGraph.canvas.conflict.title")}</StatusLabel>
      {conflict.currentVersion != null && conflict.expectedVersion != null ? (
        <span className="text-small text-ink-2">
          {t("pipelineGraph.canvas.conflict.versions", {
            current: conflict.currentVersion,
            expected: conflict.expectedVersion,
          })}
        </span>
      ) : null}
      <div className="ml-auto flex items-center gap-[8px]">
        <Button size="sm" variant="outline" onClick={onReload} data-testid="conflict-reload">
          <RefreshCw aria-hidden />
          {t("pipelineGraph.canvas.conflict.reload")}
        </Button>
        <Button
          size="sm"
          variant="destructive"
          onClick={onOverwrite}
          data-testid="conflict-overwrite"
        >
          {t("pipelineGraph.canvas.conflict.overwrite")}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          onClick={onDismiss}
          aria-label={t("pipelineGraph.canvas.conflict.dismiss")}
        >
          <X aria-hidden />
        </Button>
      </div>
    </div>
  );
}
