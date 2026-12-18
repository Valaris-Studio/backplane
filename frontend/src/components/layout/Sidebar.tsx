// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { BrandMark } from "@/components/brand/BrandMark";
import { Figure } from "@/components/signal";
import { Tooltip, TooltipContent } from "@/components/ui/tooltip";
import { useAuthModes } from "@/features/auth/api/use-auth-modes";
import { ApprovalBadge } from "@/features/approvals/components/ApprovalBadge";
import {
  DESTINATION_GROUP_LABEL_KEYS,
  availableDestinations,
  isDestinationActive,
  type DestinationGroup,
  type WorkspaceDestination,
} from "@/features/goto/destinations";
import { GoToTrigger } from "@/features/goto/GoToTrigger";
import { useCachedQueryData } from "@/features/goto/use-cached-query-data";
import { useLiveWorkspaceSlug } from "@/features/goto/use-live-workspace-slug";
import { WorkspaceSwitcher } from "@/features/goto/WorkspaceSwitcher";
import { DecisionBadge } from "@/features/resolution/DecisionBadge";
import { SessionsLiveCount } from "@/features/sessions/components/SessionsLiveCount";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { boardKeys, workspaceKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import type { Board } from "@/types/kanban";
import type { Workspace } from "@/types/workspace";
import { midRowCutHeight } from "./mid-row-cut";

interface SidebarProps {
  collapsed: boolean;
  isMobile: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

type RailSection = { group: DestinationGroup | null; destinations: WorkspaceDestination[] };

function railSections(destinations: WorkspaceDestination[]): RailSection[] {
  const sections: RailSection[] = [];
  for (const destination of destinations) {
    if (destination.foot) continue;
    const group = destination.group ?? null;
    const last = sections.at(-1);
    if (last && last.group === group) last.destinations.push(destination);
    else sections.push({ group, destinations: [destination] });
  }
  return sections;
}

export function Sidebar({ collapsed, isMobile, mobileOpen, onCloseMobile }: SidebarProps) {
  const { slug = "" } = useParams();
  // Hrefs use the ROUTE slug (links must work on the not-found screen); the
  // counters and the name use the RESOLVED one, so the rail never queries or
  // names a workspace the gate has not confirmed exists (or that was deleted).
  const resolvedSlug = useLiveWorkspaceSlug(slug);
  const workspace = useCachedQueryData<Workspace | null>(resolvedSlug ? workspaceKeys.bySlug(resolvedSlug) : null);
  // Shown once the panel or the boards page has loaded the list; never fetched here.
  const boards = useCachedQueryData<Board[]>(resolvedSlug ? boardKeys.byWorkspace(resolvedSlug) : null);
  const companionEnabled = useAuthModes().data?.companion_enabled === true;
  const { pathname } = useLocation();
  const { t } = useTranslation();
  const iconOnly = collapsed && !isMobile;
  const drawerOpen = isMobile && mobileOpen;
  // The open drawer takes focus (its name is read first) and keeps Tab inside.
  // A link followed from it needs no close of its own: AppShell closes the
  // drawer on the navigation and hands focus to the new page.
  const drawerRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(drawerRef, drawerOpen, { initialFocus: "container" });

  // Escape closes the drawer for as long as it is open, from the commit that
  // shows it: the trap arms a commit later. Only the topmost layer closes: a
  // dialog opened from the drawer (the go-to palette) takes its own Escape, a
  // menu marks it handled, and an open tip spends it before it gets here.
  const closeDrawer = useRef(onCloseMobile);
  closeDrawer.current = onCloseMobile;
  useLayoutEffect(() => {
    if (!drawerOpen) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      const dialogAbove = Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]')).some(
        (dialog) => dialog !== drawerRef.current,
      );
      if (dialogAbove) return;
      event.preventDefault();
      closeDrawer.current();
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [drawerOpen]);

  const destinations = availableDestinations(companionEnabled);
  const settings = destinations.find((destination) => destination.foot);

  // In the open drawer, end the visible list across the middle of a row, so
  // the fade lands on something and the list reads as continuing.
  const [drawerList, setDrawerList] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!drawerList || !isMobile || !mobileOpen) return;
    const list = drawerList;
    function cutMidRow() {
      list.style.maxHeight = "";
      const rows = Array.from(list.querySelectorAll("li, p"), (row) => row.getBoundingClientRect());
      const height = midRowCutHeight(list.getBoundingClientRect(), rows);
      if (height !== undefined) list.style.maxHeight = `${Math.floor(height)}px`;
    }
    cutMidRow();
    window.addEventListener("resize", cutMidRow);
    return () => {
      window.removeEventListener("resize", cutMidRow);
      list.style.maxHeight = "";
    };
  }, [drawerList, isMobile, mobileOpen]);

  function counterFor(destination: WorkspaceDestination): ReactNode {
    if (!resolvedSlug) return null;
    if (destination.key === "resolution") return <DecisionBadge workspace={resolvedSlug} compact={iconOnly} />;
    if (destination.key === "approvals") return <ApprovalBadge slug={resolvedSlug} compact={iconOnly} />;
    if (destination.key === "sessions") return <SessionsLiveCount slug={resolvedSlug} compact={iconOnly} />;
    if (destination.key === "boards" && boards?.length) {
      const spoken = <span className="sr-only">{t("shell.counters.boards", { count: boards.length })}</span>;
      // Collapsed, the count is not a signal worth a corner figure, but it stays in the name.
      if (iconOnly) return spoken;
      return (
        <Figure className="ml-auto text-figure">
          <span aria-hidden="true">{boards.length}</span>
          {spoken}
        </Figure>
      );
    }
    return null;
  }

  function item(destination: WorkspaceDestination) {
    return (
      <RailLink
        key={destination.key}
        to={destination.href(slug)}
        icon={destination.icon}
        label={t(destination.labelKey)}
        active={isDestinationActive(destination, slug, pathname)}
        sub={destination.sub}
        iconOnly={iconOnly}
      >
        {counterFor(destination)}
      </RailLink>
    );
  }

  return (
    <>
      {drawerOpen ? (
        // For the pointer only: the drawer's own close button and Escape serve the keyboard.
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-background/60"
          onClick={onCloseMobile}
        />
      ) : null}
      {/* Under 768px the rail is a drawer: a modal dialog while open, inert and
          off-screen while closed. On wider screens this frame draws no box, so
          the same rail element lives on across a resize. */}
      <div
        ref={drawerRef}
        role={drawerOpen ? "dialog" : undefined}
        aria-modal={drawerOpen ? true : undefined}
        aria-label={drawerOpen ? t("shell.drawer.label") : undefined}
        tabIndex={drawerOpen ? -1 : undefined}
        inert={isMobile && !mobileOpen}
        className={
          isMobile
            ? cn(
                "fixed inset-y-0 left-0 z-40 h-dvh w-[min(300px,calc(100vw-48px))] outline-none transition-transform duration-200 ease-out motion-reduce:transition-none",
                mobileOpen ? "translate-x-0" : "-translate-x-[110%]",
              )
            : "contents"
        }
      >
        <aside
          className={cn(
            "flex flex-col border-r border-sidebar-border bg-sidebar-background text-sidebar-foreground",
            isMobile
              ? "h-full"
              : cn(
                  "sticky top-0 z-40 h-dvh shrink-0 transition-[width] duration-200 ease-out motion-reduce:transition-none",
                  collapsed ? "w-[var(--sidebar-collapsed-width)]" : "w-[var(--sidebar-width)]",
                ),
          )}
        >
          <div
            className={cn(
              "flex h-[var(--topbar-height)] shrink-0 items-center border-b border-sidebar-border",
              iconOnly ? "justify-center" : "px-[20px]",
              drawerOpen && "justify-between pr-[8px]",
            )}
          >
            <BrandMark compact={iconOnly} />
            {drawerOpen ? (
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label={t("a11y.sidebar.closeMobile")}
                className="inline-flex size-[44px] items-center justify-center rounded-sm text-sidebar-foreground transition-colors duration-150 ease-out hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
              >
                <X className="size-[20px]" aria-hidden />
              </button>
            ) : null}
          </div>

          <div className={cn("flex min-h-0 flex-1 flex-col pb-[14px] pt-[16px]", iconOnly ? "px-[8px]" : "px-[12px]")}>
            <WorkspaceSwitcher slug={slug} name={workspace?.name} collapsed={iconOnly} />
            <GoToTrigger collapsed={iconOnly} />

            {/* The negative margin hands the scroller the rail's padding, so the
                active mark on the rail's edge is not clipped by the overflow. */}
            <nav
              ref={setDrawerList}
              aria-label={t("shell.rail.label")}
              className={cn(
                "min-h-0 flex-1 overflow-y-auto",
                iconOnly ? "-mx-[8px] px-[8px]" : "-mx-[12px] px-[12px]",
                // 44px rows cannot all fit a phone: the list fades where it
                // continues, and its end pads past the fade (2rem = 28px here).
                isMobile && "scroll-fade-bottom pb-[28px]",
              )}
            >
              {railSections(destinations).map((section) => (
                <RailSectionList
                  key={section.group ?? "top"}
                  label={section.group ? t(DESTINATION_GROUP_LABEL_KEYS[section.group]) : undefined}
                  iconOnly={iconOnly}
                >
                  {section.destinations.map(item)}
                </RailSectionList>
              ))}
            </nav>

            {settings ? (
              <ul className={cn("mt-[10px] border-t border-sidebar-border pt-[10px]", isMobile && "mt-auto")}>{item(settings)}</ul>
            ) : null}
          </div>
        </aside>
      </div>
    </>
  );
}

function RailSectionList({
  label,
  iconOnly,
  children,
}: {
  label: string | undefined;
  iconOnly: boolean;
  children: ReactNode;
}) {
  const labelId = useId();
  if (!label) return <ul className="flex flex-col gap-[2px]">{children}</ul>;
  return (
    <>
      {iconOnly ? (
        <span id={labelId} className="sr-only">{label}</span>
      ) : (
        <p id={labelId} className="px-[8px] pb-[4px] pt-[14px] text-fine font-semibold text-sidebar-muted-foreground">
          {label}
        </p>
      )}
      <ul
        aria-labelledby={labelId}
        className={cn("flex flex-col gap-[2px]", iconOnly && "mt-[8px] border-t border-sidebar-border pt-[8px]")}
      >
        {children}
      </ul>
    </>
  );
}

function RailLink({
  to,
  icon: Icon,
  label,
  active,
  sub = false,
  iconOnly,
  children,
}: {
  to: string;
  icon: WorkspaceDestination["icon"];
  label: string;
  active: boolean;
  sub?: boolean;
  iconOnly: boolean;
  children?: ReactNode;
}) {
  const link = (
    <Link
      to={to}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex items-center rounded-[4px] text-body font-medium transition-[background-color,color] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        iconOnly
          ? "mx-auto size-[36px] justify-center"
          : cn(
              // Minimum heights, so a long name wraps to a second line instead of being cut.
              "min-h-[34px] gap-[11px] px-[8px] py-[7px] max-md:min-h-[44px]",
              sub && "min-h-[30px] py-[5px] pl-[35px] text-[13.5px] max-md:min-h-[44px]",
            ),
        // Selection is weight + fill + a 3px mark on the rail's edge, never hue
        // alone. The light rail's active fill is dark green, so a state lamp
        // inside it drops its hue and keeps its shape.
        active
          ? "bg-sidebar-active font-bold text-sidebar-active-foreground before:absolute before:inset-y-[9px] before:w-[3px] before:bg-sidebar-primary [&_[data-lamp]]:text-current"
          : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        active && (iconOnly ? "before:-left-[10px]" : "before:-left-[12px]"),
      )}
    >
      <Icon className={cn("shrink-0", sub && !iconOnly ? "size-[14px]" : "size-[16px]")} aria-hidden />
      <span className={iconOnly ? "sr-only" : "min-w-0 flex-1 break-words leading-[20px]"}>{label}</span>
      {/* A bare space between the label and a counter's spoken words, or the
          accessible name runs them together ("Approvals3 approvals pending"). */}
      {children ? " " : null}
      {children}
    </Link>
  );

  return (
    <li className={iconOnly ? "flex" : undefined}>
      {iconOnly ? (
        <Tooltip>
          {link}
          <TooltipContent side="right">{label}</TooltipContent>
        </Tooltip>
      ) : (
        link
      )}
    </li>
  );
}
