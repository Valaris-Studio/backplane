// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, BookOpen, ChevronRight, Ellipsis, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { BrandMark } from "@/components/brand/BrandMark";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { ConnectionStatusIndicator } from "@/components/layout/ConnectionStatusIndicator";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent } from "@/components/ui/tooltip";
import { NotificationBell } from "@/features/notifications";
import { ObserverPanel } from "@/features/observer";
import { workspaceTrail, type Crumb } from "@/features/goto/route-trail";
import { useCachedQueryData } from "@/features/goto/use-cached-query-data";
import { useDocumentTitle, useOpenItemName } from "@/features/goto/use-document-title";
import { useDocumentationSectionTitle } from "@/features/goto/use-documentation-section-title";
import { useLiveWorkspaceSlug } from "@/features/goto/use-live-workspace-slug";
import { WorkspaceSwitcher } from "@/features/goto/WorkspaceSwitcher";
import { useSessionCrumb } from "@/features/sessions/hooks/use-session-crumb";
import { useTheme } from "@/hooks/use-theme";
import { agentKeys, boardKeys, loopTemplateKeys, teamKeys, workspaceKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import type { Board } from "@/types/kanban";
import type { Workspace } from "@/types/workspace";
import { shellTouchTargetClass, shellUtilityClass } from "./shell-utility";

interface TopBarProps {
  isMobile: boolean;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
}

type Named = { name?: string } | null | undefined;

// Rounded content width of `element`, kept current by a ResizeObserver;
// undefined until the element has a width (or where nothing measures).
function useElementWidth(element: HTMLElement | null): number | undefined {
  const [width, setWidth] = useState<number>();
  useLayoutEffect(() => {
    if (!element) return;
    // Measured once synchronously so the first paint already fits.
    const initial = Math.round(element.getBoundingClientRect().width);
    if (initial) setWidth(initial);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry?.contentRect.width ?? 0);
      setWidth(next || undefined);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return width;
}

export function TopBar({ isMobile, sidebarCollapsed, onToggleSidebar }: TopBarProps) {
  const params = useParams();
  const { pathname } = useLocation();
  const { t, i18n } = useTranslation();
  const slug = params.slug ?? pathname.split("/")[1] ?? "";
  // The trail labels the URL even when the workspace is wrong; the widgets
  // and the names read only a RESOLVED workspace, so a bad slug costs no
  // badge traffic and is never named.
  const resolvedSlug = useLiveWorkspaceSlug(params.slug);
  const { boardId, sessionId, agentId, executionId, teamId, templateRef, sectionSlug } = params;

  const workspace = useCachedQueryData<Workspace | null>(resolvedSlug ? workspaceKeys.bySlug(resolvedSlug) : null);
  const boardDetail = useCachedQueryData<Named>(resolvedSlug && boardId ? boardKeys.detail(resolvedSlug, boardId) : null);
  const boardList = useCachedQueryData<Board[]>(resolvedSlug && boardId ? boardKeys.byWorkspace(resolvedSlug) : null);
  const agent = useCachedQueryData<Named>(agentId ? agentKeys.detail(agentId) : null);
  const team = useCachedQueryData<Named>(resolvedSlug && teamId ? teamKeys.detail(resolvedSlug, teamId) : null);
  const template = useCachedQueryData<Named>(resolvedSlug && templateRef ? loopTemplateKeys.detail(resolvedSlug, templateRef, true) : null);
  const publishedTemplate = useCachedQueryData<Named>(resolvedSlug && templateRef ? loopTemplateKeys.detail(resolvedSlug, templateRef) : null);
  const sessionName = useSessionCrumb(slug, sessionId);

  const boardName =
    boardDetail?.name ?? boardList?.find((board) => board.slug === boardId || board.id === boardId)?.name;
  const sectionTitle = useDocumentationSectionTitle(sectionSlug, i18n.resolvedLanguage ?? i18n.language);

  const { crumbs, titleParts } = useMemo(
    () =>
      workspaceTrail({
        pathname,
        slug,
        params: { boardId, sessionId, agentId, executionId, teamId, templateRef, sectionSlug },
        names: {
          workspace: workspace?.name,
          board: boardName,
          session: sessionName,
          agent: agent?.name,
          team: team?.name,
          template: template?.name ?? publishedTemplate?.name,
          section: sectionTitle,
        },
        t,
      }),
    [pathname, slug, boardId, sessionId, agentId, executionId, teamId, templateRef, sectionSlug, workspace?.name, boardName, sessionName, agent?.name, team?.name, template?.name, publishedTemplate?.name, sectionTitle, t],
  );
  const openItemName = useOpenItemName();
  useDocumentTitle([openItemName, ...titleParts], Boolean(resolvedSlug));

  if (isMobile) {
    return <MobileTopBar crumbs={crumbs} slug={slug} resolvedSlug={resolvedSlug} workspaceName={workspace?.name} />;
  }
  return (
    <DesktopTopBar
      crumbs={crumbs}
      slug={slug}
      resolvedSlug={resolvedSlug}
      sidebarCollapsed={sidebarCollapsed}
      onToggleSidebar={onToggleSidebar}
    />
  );
}

function DocsLink({ slug, iconOnly = false }: { slug: string; iconOnly?: boolean }) {
  const { t } = useTranslation();
  const link = (
    <Link to={`/${slug}/documentation`} className={cn(shellUtilityClass, iconOnly && "w-[34px] justify-center px-0")}>
      <BookOpen aria-hidden />
      <span className={iconOnly ? "sr-only" : undefined}>{t("nav.docs")}</span>
    </Link>
  );
  if (!iconOnly) return link;
  return (
    <Tooltip>
      {link}
      <TooltipContent side="bottom">{t("nav.docs")}</TooltipContent>
    </Tooltip>
  );
}

// The fold for controls a bar has no room for. Closes on navigation and on
// Escape (handing focus back to its summary).
function MoreControls({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const moreRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (moreRef.current) moreRef.current.open = false;
  }, [pathname]);
  return (
    <details
      ref={moreRef}
      className="relative"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }}
    >
      <summary
        aria-label={t("a11y.topbar.moreControls")}
        className={cn(shellTouchTargetClass, "cursor-pointer list-none md:size-[34px] [&::-webkit-details-marker]:hidden md:[&_svg]:size-[16px]")}
      >
        <Ellipsis aria-hidden />
      </summary>
      <div className="absolute right-0 top-full z-30 mt-[4px] flex w-[256px] max-w-[calc(100vw-16px)] flex-col items-stretch gap-[4px] rounded-sm border border-border bg-popover p-[8px] shadow-panel [&>*]:min-h-[44px]">
        {children}
      </div>
    </details>
  );
}

function MobileTopBar({
  crumbs,
  slug,
  resolvedSlug,
  workspaceName,
}: {
  crumbs: Crumb[];
  slug: string;
  resolvedSlug: string | undefined;
  workspaceName: string | undefined;
}) {
  const { t } = useTranslation();
  const current = crumbs.at(-1)!;
  const parent = crumbs.at(-2);
  const atWorkspaceRoot = current.key === "workspace";
  return (
    <header className="sticky top-0 z-20 flex h-[var(--topbar-height)] items-center gap-[2px] border-b border-border bg-background px-[4px]">
      {/* One tap to every workspace from anywhere, as the old trail's first crumb was. */}
      <BrandMark compact className="w-[44px] shrink-0 justify-center" />
      {atWorkspaceRoot ? (
        <div className="min-w-0 flex-1">
          <WorkspaceSwitcher slug={slug} name={workspaceName} variant="bar" />
        </div>
      ) : (
        <>
          {parent ? (
            <Link to={parent.to} aria-label={t("shell.mobileNav.backTo", { place: parent.label })} className={shellTouchTargetClass}>
              <ArrowLeft aria-hidden />
            </Link>
          ) : null}
          <p className={cn("min-w-0 flex-1 truncate px-[4px] font-display text-[17px] leading-[22px] font-semibold text-foreground", current.verbatim && "normal-case")}>
            {current.label}
          </p>
        </>
      )}
      {/* A 44px target that still widens for a two-digit unread figure. */}
      <span className="inline-flex [&>button]:h-[44px] [&>button]:min-w-[44px]">
        <NotificationBell slug={resolvedSlug} />
      </span>
      <MoreControls>
        <ThemeSwitcher />
        {resolvedSlug ? <ObserverPanel slug={resolvedSlug} /> : null}
        <ConnectionStatusIndicator />
        <DocsLink slug={slug} />
        <LanguageSwitcher />
      </MoreControls>
      <span className="mr-[4px] inline-flex size-[44px] items-center justify-center">
        <AccountMenu />
      </span>
    </header>
  );
}

function DesktopTopBar({
  crumbs,
  slug,
  resolvedSlug,
  sidebarCollapsed,
  onToggleSidebar,
}: {
  crumbs: Crumb[];
  slug: string;
  resolvedSlug: string | undefined;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
}) {
  const { t } = useTranslation();
  const { theme: themeMode } = useTheme();
  const [header, setHeader] = useState<HTMLElement | null>(null);
  const [nav, setNav] = useState<HTMLElement | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const barWidth = useElementWidth(header);
  const navWidth = useElementWidth(nav);
  const [fitStep, setFitStep] = useState(0);

  // Fitting is measured, not guessed. It starts from the full bar whenever
  // the levels or the bar's width change, then takes one step per layout pass
  // (before paint) while the trail would cut its current level. It never
  // steps back on its own: a step it took widens the trail, and starting over
  // on that would oscillate. A change of the trail's room from outside (a
  // control appearing) only lets it take further steps.
  const fitKey = `${crumbs.map((crumb) => `${crumb.to}\u0000${crumb.label}`).join("\u0001")}|${barWidth ?? ""}`;
  const fittedFor = useRef(fitKey);
  useLayoutEffect(() => {
    if (fittedFor.current !== fitKey) {
      fittedFor.current = fitKey;
      if (fitStep !== 0) {
        setFitStep(0);
        return;
      }
    }
    const list = listRef.current;
    if (!nav || !list) return;
    // The current level shrinks before the list overflows, so a list that
    // fits can still be cutting it short: either case takes one more step.
    const current = list.querySelector<HTMLElement>('[aria-current="page"]');
    const currentCut = current !== null && current.scrollWidth > current.clientWidth;
    if (fitStep < LAST_FIT_STEP && (list.scrollWidth > nav.clientWidth || currentCut)) setFitStep(fitStep + 1);
  }, [fitKey, nav, navWidth, fitStep]);

  const quietWordsShed = fitStep >= FIT_STEP.shedQuietWords;
  const wordsShed = fitStep >= FIT_STEP.shedAllWords;
  const quietFolded = fitStep >= FIT_STEP.foldQuietUtilities;
  const trailFold = fitStep >= FIT_STEP.foldFirstLevel ? 2 : fitStep >= FIT_STEP.foldMiddleLevels ? 1 : 0;

  // Words shed by CSS, not by re-rendering: theme, observer and language are
  // other lanes' controls. Font size 0 hides a word but keeps it in the
  // accessible name; the observer's unread figure sets its own size, so it
  // stays visible.
  const shedWordsClass = wordsShed ? "[&_button]:gap-0 [&_button]:text-[0px] [&_select]:text-[0px]" : undefined;
  const theme = wordsShed ? (
    <Tooltip>
      <span className={cn("inline-flex", shedWordsClass)}>
        <ThemeSwitcher />
      </span>
      <TooltipContent side="bottom">{t(`theme.${themeMode}`)}</TooltipContent>
    </Tooltip>
  ) : (
    <ThemeSwitcher />
  );
  const language = (
    <span className={cn("inline-flex", quietFolded ? undefined : shedWordsClass)}>
      <LanguageSwitcher />
    </span>
  );

  return (
    <header
      ref={setHeader}
      className="sticky top-0 z-20 flex h-[var(--topbar-height)] items-center gap-[12px] border-b border-border bg-background pl-[16px] pr-[24px]"
    >
      <button
        type="button"
        onClick={onToggleSidebar}
        aria-label={t("a11y.topbar.toggleSidebar")}
        aria-expanded={!sidebarCollapsed}
        className={cn(shellUtilityClass, "w-[32px] justify-center px-0")}
      >
        {sidebarCollapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
      </button>

      <FittingTrail crumbs={crumbs} foldLevel={trailFold} navRef={setNav} listRef={listRef} />

      {/* Keyed slots: what carries a live figure (observer, notifications)
          stays in the same place in every shape, so it never remounts and
          keeps its captured events and counts. */}
      <div className="flex shrink-0 items-center gap-[2px]">
        {quietFolded ? null : <Fragment key="theme">{theme}</Fragment>}
        {resolvedSlug ? (
          <span key="observer" className={cn("inline-flex", shedWordsClass)}>
            <ObserverPanel slug={resolvedSlug} />
          </span>
        ) : null}
        <span key="notifications" className="inline-flex">
          <NotificationBell slug={resolvedSlug} />
        </span>
        <ConnectionStatusIndicator key="connection" compact={quietWordsShed} />
        {quietFolded ? null : <DocsLink key="docs" slug={slug} iconOnly={quietWordsShed} />}
        {quietFolded ? null : <Fragment key="language">{language}</Fragment>}
        {quietFolded ? (
          <MoreControls key="more">
            <ThemeSwitcher />
            <DocsLink slug={slug} />
            {language}
          </MoreControls>
        ) : null}
        <span key="account" className="ml-[6px] inline-flex">
          <AccountMenu />
        </span>
      </div>
    </header>
  );
}

// The order in which a bar short of room gives way: first the words of docs
// and the connection, then those of theme, observer and language (names and
// tooltips stay), then the trail's middle levels, then its first level, and
// only last the quiet utilities (theme, docs, language) behind "More
// controls". What carries a live figure never folds, and the current level of
// the trail is never folded away.
const FIT_STEP = { shedQuietWords: 1, shedAllWords: 2, foldMiddleLevels: 3, foldFirstLevel: 4, foldQuietUtilities: 5 } as const;
const LAST_FIT_STEP = FIT_STEP.foldQuietUtilities;

function foldedRange(level: number, count: number): [number, number] | null {
  if (level >= 2 && count >= 2) return [0, count - 2];
  if (level >= 1 && count >= 3) return [1, count - 2];
  return null;
}

// One line, always. Levels are never clipped to a few letters: when the
// trail does not fit, whole levels fold into a "…" menu that lists them,
// starting in the middle; only a current level wider than the whole bar is
// shortened with an ellipsis, as the last resort.
function FittingTrail({
  crumbs,
  foldLevel,
  navRef,
  listRef,
}: {
  crumbs: Crumb[];
  foldLevel: number;
  navRef: (element: HTMLElement | null) => void;
  listRef: RefObject<HTMLOListElement | null>;
}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const folded = foldedRange(foldLevel, crumbs.length);
  const lastIndex = crumbs.length - 1;
  const shown: Array<{ crumb: Crumb; index: number } | { hidden: Crumb[]; index: number }> = [];
  crumbs.forEach((crumb, index) => {
    if (folded && index >= folded[0] && index <= folded[1]) {
      if (index === folded[0]) shown.push({ hidden: crumbs.slice(folded[0], folded[1] + 1), index });
      return;
    }
    shown.push({ crumb, index });
  });

  return (
    <nav ref={navRef} aria-label={t("a11y.topbar.breadcrumb")} className="min-w-0 flex-1 overflow-hidden">
      <ol ref={listRef} className="flex min-w-0 flex-nowrap items-center gap-[8px] text-body font-medium text-ink-2">
        {shown.map((entry) => {
          const chevron = entry.index > 0 ? <ChevronRight className="size-[13px] shrink-0 text-muted-foreground" aria-hidden /> : null;
          if ("hidden" in entry) {
            return (
              <li key="folded" className="flex shrink-0 items-center gap-[8px]">
                {chevron}
                <DropdownMenu key={pathname}>
                  <DropdownMenuTrigger
                    aria-label={t("shell.crumbs.hidden", { count: entry.hidden.length })}
                    className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-sm hover:bg-surface-2 hover:text-foreground"
                  >
                    <Ellipsis className="size-[16px]" aria-hidden />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-max max-w-[min(360px,calc(100vw-16px))]">
                    {entry.hidden.map((crumb) => (
                      <Link
                        key={crumb.key}
                        to={crumb.to}
                        role="menuitem"
                        tabIndex={-1}
                        className="flex min-h-[34px] items-center rounded-sm px-[10px] py-[6px] text-body outline-none transition-colors duration-150 hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground pointer-coarse:min-h-[44px]"
                      >
                        {crumb.label}
                      </Link>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          }
          const { crumb, index } = entry;
          const isCurrent = index === lastIndex;
          return (
            <li key={crumb.key} className={cn("flex items-center gap-[8px]", isCurrent ? "min-w-0 shrink" : "shrink-0")}>
              {chevron}
              <Link
                to={crumb.to}
                aria-current={isCurrent ? "page" : undefined}
                title={crumb.label}
                className={cn(
                  "block whitespace-nowrap rounded-sm transition-colors duration-150 ease-out hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isCurrent && "min-w-0 truncate font-semibold text-foreground",
                  crumb.verbatim && "normal-case",
                )}
              >
                {crumb.label}
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
