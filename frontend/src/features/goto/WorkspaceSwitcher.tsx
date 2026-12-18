// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, LayoutGrid } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent } from "@/components/ui/tooltip";
import { useWorkspaces } from "@/features/workspaces/api/use-workspaces";
import { workspaceHref } from "@/features/workspaces/lib/workspace-directory";
import { cn } from "@/lib/utils";
import { foldForSearch, matchesSearch } from "./fold-for-search";

const menuLinkClass =
  "flex min-h-[36px] items-center gap-[8px] rounded-sm px-[12px] py-[6px] text-body outline-none transition-colors duration-150 ease-out hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground max-md:min-h-[44px]";

// The rail's head: the workspace you are in, and the menu to any other.
// `name` is undefined while the workspace has not resolved; the head then
// reads "Workspace" rather than echoing the slug from the address bar.
export function WorkspaceSwitcher({
  slug,
  name,
  collapsed = false,
  variant = "rail",
}: {
  slug: string;
  name: string | undefined;
  collapsed?: boolean;
  // "bar": the compact top bar under 768px, on the page canvas instead of the rail.
  variant?: "rail" | "bar";
}) {
  const { t } = useTranslation();
  const location = useLocation();
  const shownName = name ?? t("common.workspace");

  const menu = (
    // Re-keyed per navigation so a chosen workspace closes the menu.
    <DropdownMenu key={location.key}>
      <DropdownMenuTrigger
        aria-label={t("shell.switcher.trigger", { name: shownName })}
        className={cn(
          variant === "bar"
            ? "flex min-h-[44px] max-w-full items-center gap-[8px] rounded-sm px-[10px] text-left text-foreground hover:bg-surface-2"
            : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-sidebar-ring",
          variant === "rail" &&
            (collapsed
              ? "mx-auto mb-[8px] inline-flex size-[36px] items-center justify-center rounded-sm font-display text-body font-semibold"
              : "flex w-full min-w-0 items-center gap-[10px] rounded-sm px-[8px] pb-[12px] pt-[6px] text-left max-md:min-h-[44px]"),
        )}
      >
        {collapsed ? (
          <span aria-hidden>{shownName.slice(0, 1).toLocaleUpperCase()}</span>
        ) : (
          <>
            <span
              className={cn(
                "min-w-0 flex-1 truncate font-display font-semibold",
                variant === "bar" ? "text-[17px] leading-[22px]" : "text-[16px] leading-[20px] text-sidebar-accent-foreground",
              )}
            >
              {shownName}
            </span>
            <ChevronDown className="size-[14px] shrink-0 opacity-75" aria-hidden />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[288px] max-w-[calc(100vw-16px)]">
        <WorkspaceChoices currentSlug={slug} />
      </DropdownMenuContent>
    </DropdownMenu>
  );

  // The menu's own wrapper is sized by its content, so in the bar a long name
  // would run under the controls beside it; here every box gives way and the
  // name ends in an ellipsis instead.
  if (variant === "bar") return <div className="flex min-w-0 [&>div]:min-w-0">{menu}</div>;
  if (!collapsed) return menu;
  return (
    <Tooltip>
      {menu}
      <TooltipContent side="right">{shownName}</TooltipContent>
    </Tooltip>
  );
}

// Inside the menu content, so the list is read when the menu opens and the
// filter resets each time it closes.
function WorkspaceChoices({ currentSlug }: { currentSlug: string }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const workspaces = useWorkspaces();
  const foldedQuery = foldForSearch(query);
  const matches = (workspaces.data ?? []).filter((workspace) => matchesSearch(workspace.name, foldedQuery));

  return (
    <>
      <div className="px-[4px] pb-[6px]">
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label={t("shell.switcher.filter")}
          placeholder={t("shell.switcher.filter")}
          autoComplete="off"
          className="h-[36px] w-full rounded-sm bg-background px-[10px] text-body text-foreground shadow-[inset_0_0_0_1px_var(--color-control)] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:h-[44px]"
        />
      </div>
      <div className="max-h-[288px] overflow-y-auto">
        {workspaces.isPending ? (
          <p className="px-[12px] py-[8px] text-small text-muted-foreground">{t("shell.switcher.loading")}</p>
        ) : workspaces.isError ? (
          <p className="px-[12px] py-[8px] text-small text-failure">{t("shell.switcher.error")}</p>
        ) : matches.length === 0 ? (
          <p className="px-[12px] py-[8px] text-small text-muted-foreground">{t("shell.switcher.empty", { query: query.trim() })}</p>
        ) : (
          matches.map((workspace) => {
            const isCurrent = workspace.slug === currentSlug;
            return (
              <Link
                key={workspace.id}
                to={workspaceHref(workspace.slug)}
                role="menuitem"
                tabIndex={-1}
                aria-current={isCurrent ? "true" : undefined}
                className={cn(menuLinkClass, isCurrent && "font-semibold")}
              >
                <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
                {isCurrent ? (
                  <>
                    <Check className="size-[16px] shrink-0" aria-hidden />
                    <span className="sr-only">{`, ${t("shell.switcher.current")}`}</span>
                  </>
                ) : null}
              </Link>
            );
          })
        )}
      </div>
      <DropdownMenuSeparator />
      <Link to="/" role="menuitem" tabIndex={-1} className={menuLinkClass}>
        <LayoutGrid className="size-[16px] shrink-0 text-muted-foreground" aria-hidden />
        {t("shell.switcher.all")}
      </Link>
    </>
  );
}
