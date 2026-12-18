// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { ExternalLink } from "lucide-react";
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
            className="font-display text-[22px] leading-[28px] font-semibold tracking-[-0.01em] break-words text-balance text-foreground outline-none"
          >
            {source.name}
          </h2>
          {source.note && <SourceNoteTooltip note={source.note} />}
        </div>
        <a
          href={source.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex max-w-full items-center gap-1 rounded-sm font-data text-figure break-all text-ink-2 underline decoration-control decoration-1 underline-offset-4 hover:text-foreground hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {source.source}
          <ExternalLink aria-hidden className="h-3 w-3 shrink-0" />
        </a>
        <ul role="list" className="flex flex-wrap gap-x-3 gap-y-0.5 text-small text-muted-foreground">
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      </div>

      <p className="max-w-[65ch] text-body text-ink-2">{source.description}</p>

      {(source.tags ?? []).length > 0 && (
        <p className="flex flex-wrap gap-x-2 text-small text-muted-foreground">
          {source.tags.map((tag, index) => (
            <span key={tag} className="inline-flex gap-x-2">
              {index > 0 && <span aria-hidden>·</span>}
              <span>{tag}</span>
            </span>
          ))}
        </p>
      )}

      {includedSkillNames.length > 0 && (
        <p className="max-w-[65ch] text-body text-ink-2">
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
