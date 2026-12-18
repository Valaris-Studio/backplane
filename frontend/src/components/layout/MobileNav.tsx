// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Link, useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Menu, Search } from "lucide-react";
import { WORKSPACE_DESTINATIONS, isDestinationActive, type DestinationKey } from "@/features/goto/destinations";
import { useGoTo } from "@/features/goto/go-to-context";
import { DecisionBadge } from "@/features/resolution/DecisionBadge";
import { useLiveWorkspaceSlug } from "@/features/goto/use-live-workspace-slug";
import { cn } from "@/lib/utils";

// The three places used most on a phone; everything else is one tap away
// under More, which opens the full rail.
const BAR_DESTINATIONS: { key: DestinationKey; labelKey: string }[] = [
  { key: "dashboard", labelKey: "nav.dashboard" },
  { key: "boards", labelKey: "nav.boards" },
  { key: "resolution", labelKey: "shell.mobileNav.center" },
];

const itemClass =
  "relative flex min-h-[44px] flex-col items-center justify-center gap-[3px] text-fine font-medium text-sidebar-foreground transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring [&_svg]:size-[20px]";

// Selection: weight, full ink and a 3px mark on the bar's top edge.
const activeClass =
  "font-bold text-sidebar-accent-foreground before:absolute before:inset-x-[24%] before:-top-px before:h-[3px] before:bg-sidebar-primary";

export function MobileNav({ moreOpen, onOpenMore }: { moreOpen: boolean; onOpenMore: () => void }) {
  const { t } = useTranslation();
  const params = useParams();
  const { pathname } = useLocation();
  const slug = params.slug ?? pathname.split("/")[1] ?? "";
  const resolvedSlug = useLiveWorkspaceSlug(params.slug);
  const { openGoTo } = useGoTo();

  return (
    <nav
      aria-label={t("shell.mobileNav.label")}
      // Behind the open drawer's veil: out of reach until it closes.
      inert={moreOpen}
      className="fixed inset-x-0 bottom-0 z-30 grid h-[calc(64px+env(safe-area-inset-bottom))] grid-cols-5 border-t border-sidebar-border bg-sidebar-background pb-[env(safe-area-inset-bottom)]"
    >
      {BAR_DESTINATIONS.map(({ key, labelKey }) => {
        const destination = WORKSPACE_DESTINATIONS.find((entry) => entry.key === key)!;
        const active = isDestinationActive(destination, slug, pathname);
        const Icon = destination.icon;
        return (
          <Link
            key={key}
            to={destination.href(slug)}
            aria-current={active ? "page" : undefined}
            className={cn(itemClass, active && activeClass)}
          >
            <Icon aria-hidden />
            {t(labelKey)}
            {key === "resolution" && resolvedSlug ? (
              <>
                {" "}
                <DecisionBadge
                  workspace={resolvedSlug}
                  compact
                  className="left-[calc(50%+6px)] right-auto top-[8px] bg-sidebar-accent px-[4px] font-bold text-sidebar-accent-foreground"
                />
              </>
            ) : null}
          </Link>
        );
      })}
      <button type="button" onClick={(event) => openGoTo(event.currentTarget)} className={itemClass}>
        <Search aria-hidden />
        {t("shell.mobileNav.search")}
      </button>
      <button type="button" onClick={onOpenMore} aria-expanded={moreOpen} className={itemClass}>
        <Menu aria-hidden />
        {t("shell.mobileNav.more")}
      </button>
    </nav>
  );
}
