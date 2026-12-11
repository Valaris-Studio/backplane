// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

const sections = ["card", "related", "execution"] as const;
export type CardSection = typeof sections[number];

interface Props {
  section: CardSection;
  onSelect: (section: CardSection) => void;
  fieldId: (name: string) => string;
}

export function CardSectionTabs({ section, onSelect, fieldId }: Props) {
  const { t } = useTranslation();
  return (
    <div role="tablist" aria-label={t("cards.sheet.sections")} className="flex shrink-0 gap-3 border-b border-border px-4 sm:gap-5 sm:px-6">
      {sections.map((item, index) => (
        <button
          type="button"
          key={item}
          id={fieldId(`tab-${item}`)}
          role="tab"
          aria-selected={section === item}
          aria-controls={fieldId(item)}
          tabIndex={section === item ? 0 : -1}
          className={cn(
            "-mb-px min-h-10 border-b-2 px-1 text-sm font-medium focus-visible:outline-ring",
            item === section ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
          )}
          onClick={() => onSelect(item)}
          onKeyDown={(event) => {
            const nextIndex = {
              Home: 0, End: sections.length - 1,
              ArrowLeft: (index + sections.length - 1) % sections.length,
              ArrowRight: (index + 1) % sections.length,
            }[event.key];
            if (nextIndex === undefined) return;
            event.preventDefault();
            const next = sections[nextIndex]!;
            onSelect(next);
            document.getElementById(fieldId(`tab-${next}`))?.focus();
          }}
        >
          {t(`cards.sheet.${item}`)}
        </button>
      ))}
    </div>
  );
}
