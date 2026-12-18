// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight, ChevronDown, Download } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import {
  readFlag,
  writeFlag,
} from "@/features/dashboard/utils/onboarding-storage";
import { cn } from "@/lib/utils";
import type { Skill } from "@/types/skill";
import { skillVersionExportUrl } from "../../api/use-skills";
import { CopyablePrompt } from "../guide/GuidePrompt";
import { GuideText } from "../guide/GuideText";
import { promptSafeValues } from "../guide/prompt-values";
import {
  DETAIL_SECTION_CLASS,
  DETAIL_SECTION_HEADING_CLASS,
} from "./SkillOriginBlock";

// One flag for every skill: someone who folds the panel has read it once
// and wants the skill's content higher up from then on.
const USE_PANEL_FOLDED_KEY = "valaris:skillUsePanel:folded";

const SUBHEADING_CLASS = "text-body font-semibold text-foreground";

interface UseSkillPanelProps {
  workspaceSlug: string;
  skill: Skill;
  /** The newest draft or proposal, named when nothing is published yet. */
  versionToPublish: number | null;
  canWriteSkills: boolean;
}

/** How this one skill reaches agents: bound to a board for runs, or
 * installed in a person's own agent. */
export function UseSkillPanel({
  workspaceSlug,
  skill,
  versionToPublish,
  canWriteSkills,
}: UseSkillPanelProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const bodyId = useId();
  const [folded, setFolded] = useState(() => readFlag(USE_PANEL_FOLDED_KEY));
  const publishedVersion = skill.latest_published_version;

  if (skill.archived_at || publishedVersion === null) {
    const unavailableReason = skill.archived_at
      ? t("skills.use.archived")
      : !canWriteSkills
        ? t("skills.use.notPublishedNoRights")
        : versionToPublish !== null
          ? t("skills.use.notPublished", { version: versionToPublish })
          : null;
    // A publisher is told which version to publish, which loads with the skill.
    if (unavailableReason === null) return null;
    return (
      <section
        aria-labelledby={headingId}
        className={DETAIL_SECTION_CLASS + " space-y-1.5"}
      >
        <h3 id={headingId} className={DETAIL_SECTION_HEADING_CLASS}>
          {t("skills.use.title")}
        </h3>
        <p className="text-body text-muted-foreground">{unavailableReason}</p>
      </section>
    );
  }

  function toggleFolded() {
    setFolded((wasFolded) => {
      writeFlag(USE_PANEL_FOLDED_KEY, !wasFolded);
      return !wasFolded;
    });
  }

  const promptValues = promptSafeValues({
    workspace: workspaceSlug,
    skill: skill.slug,
  });

  return (
    <section
      aria-labelledby={headingId}
      className={DETAIL_SECTION_CLASS + " @container"}
    >
      <h3 id={headingId} className={DETAIL_SECTION_HEADING_CLASS}>
        <button
          type="button"
          aria-expanded={!folded}
          aria-controls={bodyId}
          onClick={toggleFolded}
          className="-m-1 inline-flex min-h-[44px] items-center gap-1.5 rounded-sm p-1 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("skills.use.title")}
          <ChevronDown
            aria-hidden
            className={cn(
              "h-3.5 w-3.5 motion-safe:transition-transform motion-safe:duration-200",
              folded && "-rotate-90",
            )}
          />
        </button>
      </h3>

      <div id={bodyId} hidden={folded} className="mt-3 space-y-4">
        <div className="grid gap-4 @xl:grid-cols-2 @xl:gap-6">
          <div className="min-w-0 space-y-2">
            <h4 className={SUBHEADING_CLASS}>{t("skills.use.agent.title")}</h4>
            <p className="text-body text-muted-foreground">
              {t("skills.use.agent.ask")}
            </p>
            <CopyablePrompt
              topic={t("skills.use.agent.promptTopic")}
              prompt={t("skills.use.prompts.install", promptValues)}
            />
            {/* The path moves to its own line as a whole rather than
                breaking at a hyphen; it breaks inside only when it is wider
                than the column. */}
            <p className="text-body leading-6 text-muted-foreground [&_code]:inline-block [&_code]:max-w-full [&_code]:break-all [&_code]:leading-5">
              <GuideText
                text={t("skills.use.agent.zip", { skill: skill.slug })}
              />
            </p>
            <a
              href={skillVersionExportUrl(
                workspaceSlug,
                skill.slug,
                publishedVersion,
              )}
              download
              aria-label={t("skills.export.downloadZipLabel", {
                version: publishedVersion,
              })}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Download aria-hidden />
              {t("skills.export.downloadZip")}
            </a>
          </div>

          <div className="min-w-0 space-y-2">
            <h4 className={SUBHEADING_CLASS}>{t("skills.use.runs.title")}</h4>
            <p className="text-body leading-6 text-muted-foreground">
              {t("skills.use.runs.howTo")}
            </p>
            <Link
              to={`/${workspaceSlug}/boards`}
              className="inline-flex items-center gap-1 rounded-sm text-body font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("skills.use.runs.manage")}
              <ArrowRight aria-hidden className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          <h4 className={SUBHEADING_CLASS}>{t("skills.use.improve.title")}</h4>
          <p className="text-body text-muted-foreground">
            {t("skills.use.improve.ask")}
          </p>
          <CopyablePrompt
            topic={t("skills.guide.promptTopics.improve")}
            prompt={t("skills.guide.prompts.improve", promptValues)}
          />
        </div>
      </div>
    </section>
  );
}
