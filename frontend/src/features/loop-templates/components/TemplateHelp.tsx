// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { CircleHelp } from "lucide-react";
import { RichTooltip } from "@/components/ui/rich-tooltip";

// The help for a field sits BESIDE its label, never around it: a help button
// wrapped around a <label> would, on one click, both open the panel and move
// focus to the field. RichTooltip makes this plain content a button named by
// its words ("More about max_iterations").
export function TemplateHelp({
  i18nKey,
  about,
  testId,
  side = "right",
}: {
  i18nKey: string;
  about: string;
  testId?: string;
  side?: "top" | "bottom" | "left" | "right";
}) {
  const { t } = useTranslation();
  return (
    <RichTooltip i18nKey={i18nKey} side={side}>
      <span
        data-testid={testId}
        data-tooltip-key={i18nKey}
        className="inline-grid size-[24px] place-items-center text-ink-2 hover:text-foreground pointer-coarse:size-[44px]"
      >
        <CircleHelp aria-hidden="true" className="size-[14px]" />
        <span className="sr-only">{t("loopTemplates.detail.helpAbout", { name: about })}</span>
      </span>
    </RichTooltip>
  );
}
