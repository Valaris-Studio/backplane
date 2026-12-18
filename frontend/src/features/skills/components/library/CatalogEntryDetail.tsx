// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { hasToolsets, type SkillCatalogEntry } from "@/types/skill";

interface CatalogEntryDetailProps {
  entry: SkillCatalogEntry;
  canWriteSkills: boolean;
  onActivate: () => void;
  activatePending: boolean;
}

// The catalog route serves a name, a description and toolsets, never the
// skill's files: there is nothing to preview before activating.
export function CatalogEntryDetail({
  entry,
  canWriteSkills,
  onActivate,
  activatePending,
}: CatalogEntryDetailProps) {
  const { t } = useTranslation();
  return (
    <>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h2
            tabIndex={-1}
            className="font-display text-[22px] leading-[28px] font-semibold tracking-[-0.01em] break-words text-balance text-foreground outline-none"
          >
            {entry.name}
          </h2>
          <span className="text-small font-medium text-ink-2">
            {t("skills.detail.provenanceCatalog")}
          </span>
          {hasToolsets(entry) &&
            (entry.toolsets ?? []).map((toolsetId) => (
              <span
                key={toolsetId}
                data-testid="skill-toolset-chip"
                className="font-data text-figure text-ink-2"
              >
                {toolsetId}
              </span>
            ))}
        </div>
        <p className="max-w-[65ch] text-body text-ink-2">{entry.description}</p>
      </div>

      {canWriteSkills ? (
        <div className="space-y-2">
          <Button type="button" disabled={activatePending} onClick={onActivate}>
            {t("skills.catalog.activate")}
          </Button>
          <p className="text-body text-muted-foreground">
            {t("skills.catalog.detailNote")}
          </p>
        </div>
      ) : (
        <p className="text-body text-muted-foreground">
          {t("skills.catalog.needsRights")}
        </p>
      )}
    </>
  );
}
