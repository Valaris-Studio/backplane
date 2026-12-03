// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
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
        <div className="flex flex-wrap items-center gap-2">
          <h2
            tabIndex={-1}
            className="break-words text-lg font-semibold text-foreground outline-none"
          >
            {entry.name}
          </h2>
          <Badge variant="secondary">
            {t("skills.detail.provenanceCatalog")}
          </Badge>
          {hasToolsets(entry) &&
            (entry.toolsets ?? []).map((toolsetId) => (
              <Badge
                key={toolsetId}
                variant="secondary"
                data-testid="skill-toolset-chip"
              >
                {toolsetId}
              </Badge>
            ))}
        </div>
        <p className="text-sm text-muted-foreground">{entry.description}</p>
      </div>

      {canWriteSkills ? (
        <div className="space-y-2">
          <Button type="button" disabled={activatePending} onClick={onActivate}>
            {t("skills.catalog.activate")}
          </Button>
          <p className="text-sm text-muted-foreground">
            {t("skills.catalog.detailNote")}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("skills.catalog.needsRights")}
        </p>
      )}
    </>
  );
}
