// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { AudioWaveform, Bookmark, Inbox, LayoutGrid } from "lucide-react";
import { Figure } from "@/components/signal";
import { ContextLink } from "@/components/shared/ContextLink";
import { resolutionCenterLink } from "@/features/resolution/decision-links";
import { useCompanionEnabled } from "@/features/sessions/api/use-sessions";
import { cn } from "@/lib/utils";

interface HomeNavigationProps {
  compact: boolean;
  total: number;
  showDirectory: () => void;
}

export function HomeNavigation({ compact, total, showDirectory }: HomeNavigationProps) {
  const { t } = useTranslation();
  const companion = useCompanionEnabled();
  const row = cn(
    "flex min-h-[40px] w-full items-center gap-[10px] rounded-[var(--radius-cap)] px-[10px] text-left text-small font-semibold hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px] [&>svg]:size-[16px] [&>svg]:shrink-0",
    compact && "justify-center",
  );
  const label = compact ? "sr-only" : undefined;
  const group = cn("px-[10px] pb-[10px] text-fine font-bold text-ink-2", label);
  return (
    <nav aria-label={t("resolutionPanels.navigation")} className="flex min-h-full flex-col gap-[6px] bg-sidebar-background px-[10px] py-[26px]">
      <h2 className={group}>{t("homePanels.main")}</h2>
      <button onClick={showDirectory} aria-current="page" title={t("homePanels.title")} className={cn(row, "bg-sidebar-active text-sidebar-active-foreground hover:bg-sidebar-active/90")}>
        <LayoutGrid aria-hidden /><span className={label}>{t("homePanels.title")}</span>
        {!compact && <Figure className="ml-auto">{total}</Figure>}
      </button>
      <ContextLink to={resolutionCenterLink()} title={t("homePanels.resolve")} className={row}>
        <Inbox aria-hidden /><span className={label}>{t("homePanels.resolve")}</span>
      </ContextLink>
      <h2 className={cn(group, "mt-[24px]")}>{t("homePanels.personal")}</h2>
      {companion && (
        <ContextLink to="/-/sessions" title={t("shell.sessions")} className={row}>
          <AudioWaveform aria-hidden /><span className={label}>{t("shell.sessions")}</span>
        </ContextLink>
      )}
      <ContextLink to={resolutionCenterLink(undefined, { view: "watches" })} title={t("homePanels.watches")} className={row}>
        <Bookmark aria-hidden /><span className={label}>{t("homePanels.watches")}</span>
      </ContextLink>
    </nav>
  );
}
