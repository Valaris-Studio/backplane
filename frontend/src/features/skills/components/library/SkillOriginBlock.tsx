// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, Github } from "lucide-react";
import type {
  SkillImportedSource,
  SkillImportRequest,
  SkillUpstreamCheck,
} from "@/types/skill";
import { GuideText } from "../guide/GuideText";
import {
  isRepositoryRoot,
  shortCommit,
  skillFolderOf,
  updateImportRequest,
} from "./skill-origin";
import { SkillUpdateCheck } from "./SkillUpdateCheck";
import { SourceNoteTooltip } from "./SourceNoteTooltip";

export const DETAIL_SECTION_HEADING_CLASS =
  "text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-muted-foreground";
export const DETAIL_SECTION_CLASS =
  "rounded-[var(--radius-md)] border border-border/70 bg-[color:var(--color-surface-1)] p-3";

interface SkillOriginBlockProps {
  workspaceSlug: string;
  skillSlug: string;
  archived: boolean;
  source: SkillImportedSource;
  storedCheck: SkillUpstreamCheck | null;
  canImportSkills: boolean;
  onImportFrom?: (request: SkillImportRequest) => void;
}

/** Where an imported skill came from, and whether its source has moved on. */
export function SkillOriginBlock({
  workspaceSlug,
  skillSlug,
  archived,
  source,
  storedCheck,
  canImportSkills,
  onImportFrom,
}: SkillOriginBlockProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const folder = skillFolderOf(source.skill_path);
  const lineValues = { version: source.version, commit: shortCommit(source.commit) };
  const importedLine =
    source.ref_kind === "commit"
      ? t("skills.origin.importedLineFixedCommit", lineValues)
      : source.ref
        ? t("skills.origin.importedLine", { ...lineValues, ref: source.ref })
        : t("skills.origin.importedLineDefaultBranch", lineValues);

  return (
    <section
      aria-labelledby={headingId}
      className={DETAIL_SECTION_CLASS + " space-y-2.5"}
    >
      <div className="flex items-center gap-0.5">
        <h3 id={headingId} className={DETAIL_SECTION_HEADING_CLASS}>
          {t("skills.origin.title")}
        </h3>
        <SourceNoteTooltip
          label={t("skills.origin.about")}
          note={t("skills.origin.githubHelp", { repository: source.source })}
        />
      </div>

      <div className="space-y-1">
        <a
          href={source.source_url}
          target="_blank"
          rel="noreferrer"
          className="group inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-[var(--radius-cap)] text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Github aria-hidden className="h-4 w-4 shrink-0 text-foreground" />
          <span className="font-medium text-foreground underline-offset-2 group-hover:underline">
            {source.source}
          </span>
          {!isRepositoryRoot(folder) && (
            <span className="min-w-0 break-all font-mono text-xs text-muted-foreground">
              {folder}
            </span>
          )}
          <ExternalLink
            aria-hidden
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
          />
        </a>
        <p className="text-xs leading-5 text-muted-foreground">
          <GuideText text={importedLine} />
        </p>
      </div>

      <SkillUpdateCheck
        workspaceSlug={workspaceSlug}
        skillSlug={skillSlug}
        source={source}
        storedCheck={storedCheck}
        archived={archived}
        mayCheck={canImportSkills}
        onGetUpdate={onImportFrom && (() => onImportFrom(updateImportRequest(source)))}
      />
    </section>
  );
}
