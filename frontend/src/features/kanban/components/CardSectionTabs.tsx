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
    <div role="tablist" aria-label={t("cards.sheet.sections")} className="mt-[12px] flex shrink-0 border-b border-border px-[8px] sm:mt-[14px] sm:pl-[20px] sm:pr-[28px]">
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
            // 15px on a phone is the comp's own size there; it has no named step but the status sentence's.
            "-mb-px inline-flex h-[44px] items-center border-b-2 px-[10px] text-[15px] transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:h-[38px] sm:text-body",
            item === section
              ? "border-primary font-bold text-foreground"
              : "border-transparent font-medium text-ink-2 hover:text-foreground",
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
