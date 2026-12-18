// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { MonitorCog, MoonStar, SunMedium } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTheme, type ThemeMode } from "@/hooks/use-theme";
import { useTranslation } from "react-i18next";

const themeIcons = {
  light: SunMedium,
  dark: MoonStar,
  system: MonitorCog,
} as const;

export function ThemeSwitcher() {
  const { t } = useTranslation();
  const { theme, setTheme } = useTheme();
  const Icon = themeIcons[theme];

  // No wrapping RichTooltip — the icon + label make the affordance obvious,
  // and stacking a hover tooltip over the trigger blocked clicks.
  return (
    <DropdownMenu>
      {/* The same kind of control as its neighbours in the bars ("Docs", the
          language switcher): 13px at weight 500 in a 34px row. */}
      <DropdownMenuTrigger className="inline-flex h-[34px] items-center gap-[7px] rounded-[var(--radius-cap)] px-2 text-small font-medium text-ink-2 hover:bg-accent hover:text-accent-foreground pointer-coarse:h-[44px]">
        <Icon className="size-[16px]" />
        {/* Named "Theme: Dark": the visible value leads the speech target. The
            space is a bare text node, which flex layout drops but the name keeps. */}
        <span className="sr-only">{t("theme.namePrefix")}</span>{" "}
        {t(`theme.${theme}`)}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-[176px]">
        {(["system", "light", "dark"] as ThemeMode[]).map((value) => {
          const ItemIcon = themeIcons[value];
          return (
            <DropdownMenuItem key={value} onClick={() => setTheme(value)}>
              <ItemIcon className="size-[16px]" />
              {t(`theme.${value}`)}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
