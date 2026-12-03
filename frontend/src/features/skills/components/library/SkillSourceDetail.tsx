// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SkillSource } from "@/types/skill";
import { SourceNoteTooltip } from "./SourceNoteTooltip";

interface SkillSourceDetailProps {
  source: SkillSource;
  /** Absent when this person may not import. */
  onBrowse?: () => void;
}

export function SkillSourceDetail({ source, onBrowse }: SkillSourceDetailProps) {
  const { t } = useTranslation();
  const facts = [
    source.publisher,
    typeof source.skills_count === "number"
      ? t("skills.import.source.skillsCount", { count: source.skills_count })
      : null,
    source.ref ? t("skills.import.source.pinnedTo", { ref: source.ref }) : null,
  ].filter((fact) => fact !== null && fact !== "");
  const includedSkillNames = (source.highlights ?? []).map(
    (skill) => skill.name,
  );

  return (
    <>
      <div className="space-y-1">
        <div className="flex items-center gap-1">
          <h2
            tabIndex={-1}
            className="break-words text-lg font-semibold text-foreground outline-none"
          >
            {source.name}
          </h2>
          {source.note && <SourceNoteTooltip note={source.note} />}
        </div>
        <a
          href={source.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex max-w-full items-center gap-1 break-all font-mono text-xs text-primary underline-offset-4 hover:underline"
        >
          {source.source}
          <ExternalLink aria-hidden className="h-3 w-3 shrink-0" />
        </a>
        <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      </div>

      <p className="text-sm text-muted-foreground">{source.description}</p>

      {(source.tags ?? []).length > 0 && (
        <div className="flex flex-wrap gap-1">
          {source.tags.map((tag) => (
            <Badge key={tag} variant="secondary">
              {tag}
            </Badge>
          ))}
        </div>
      )}

      {includedSkillNames.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {t("skills.import.source.includes", {
            names: includedSkillNames.join(", "),
          })}
        </p>
      )}

      {onBrowse && (
        <Button type="button" onClick={onBrowse}>
          {t("skills.import.source.browseSkills")}
        </Button>
      )}
    </>
  );
}
