// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { BookMarked, Github, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { originKindOf, originRepository, type SkillOriginKind } from "./skill-origin";

const ORIGIN_ICON: Record<SkillOriginKind, LucideIcon> = {
  github: Github,
  catalog: BookMarked,
};

const ORIGIN_LABEL_KEY: Record<SkillOriginKind, string> = {
  github: "skills.origin.github",
  catalog: "skills.detail.provenanceCatalog",
};

/** What a skill's origin means for it, or null for one written here. */
export function useOriginHelp(origin: string | null): string | null {
  const { t } = useTranslation();
  switch (originKindOf(origin)) {
    case "github":
      return t("skills.origin.githubHelp", {
        repository: originRepository(origin ?? ""),
      });
    case "catalog":
      return t("skills.origin.catalogHelp");
    default:
      return null;
  }
}

/** The list row's glyph. Hover-only on purpose: it sits inside an option,
 * which cannot hold a control, and its label is read as part of the row. */
export function SkillOriginGlyph({ origin }: { origin: string | null }) {
  const { t } = useTranslation();
  const help = useOriginHelp(origin);
  const kind = originKindOf(origin);
  if (!kind || !help) return null;
  const Icon = ORIGIN_ICON[kind];

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="img"
          aria-label={t(ORIGIN_LABEL_KEY[kind])}
          className="flex h-4 w-4 shrink-0 items-center justify-center text-muted-foreground"
        >
          <Icon aria-hidden className="h-3.5 w-3.5" />
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" variant="info" avoidCollisions>
        {help}
      </TooltipContent>
    </Tooltip>
  );
}

/** The detail header's chip. Focusable, so the explanation is reachable
 * from the keyboard too. */
export function SkillOriginBadge({ origin }: { origin: string | null }) {
  const { t } = useTranslation();
  const help = useOriginHelp(origin);
  const kind = originKindOf(origin);
  if (!kind || !help) return null;
  const Icon = ORIGIN_ICON[kind];

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="secondary" tabIndex={0} className="cursor-default">
          <Icon aria-hidden className="h-3 w-3" />
          {t(ORIGIN_LABEL_KEY[kind])}
        </Badge>
      </TooltipTrigger>
      <TooltipContent side="bottom" variant="info" avoidCollisions>
        {help}
      </TooltipContent>
    </Tooltip>
  );
}
