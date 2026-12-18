// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { ChevronDown, Globe } from "lucide-react";
import {
  LOCALE_METADATA,
  type SupportedLanguage,
} from "@/i18n/supported-languages";
import { cn } from "@/lib/utils";

export function LanguageSwitcher() {
  const { i18n, t } = useTranslation();

  function selectLanguage(language: SupportedLanguage) {
    void i18n.changeLanguage(language);
    localStorage.setItem("i18n-lang", language);
  }

  const current =
    LOCALE_METADATA.find(({ code }) => code === i18n.language) ??
    LOCALE_METADATA[0];

  return (
    <div
      className="relative inline-flex items-center"
      title={t("ui.tooltips.chrome.languageSwitcher.summary")}
    >
      <Globe
        className="pointer-events-none absolute left-2 size-[16px] text-ink-2"
        aria-hidden="true"
      />
      <select
        value={current.code}
        onChange={(event) =>
          selectLanguage(event.target.value as SupportedLanguage)
        }
        aria-label={t("a11y.languageSwitcher")}
        // field-sizing fits the select to the chosen code, so the globe, the
        // code and the chevron read as one control.
        className={cn(
          "h-[34px] cursor-pointer appearance-none rounded-[var(--radius-cap)] bg-transparent pl-[31px] pr-[28px] text-small font-medium text-ink-2 transition-colors duration-150 [field-sizing:content]",
          "hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-[44px]",
        )}
      >
        {LOCALE_METADATA.map((language) => (
          <option key={language.code} value={language.code}>
            {language.label}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-2 size-[14px] text-muted-foreground"
        aria-hidden="true"
      />
    </div>
  );
}
