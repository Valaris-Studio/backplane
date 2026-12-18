// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { RouteErrorBoundary } from "@/components/shared/PageErrorBoundary";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Outlet, useLocation, useParams } from "react-router-dom";
import { GoToProvider } from "@/features/goto/GoToProvider";
import { useLiveWorkspaceSlug } from "@/features/goto/use-live-workspace-slug";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useCostAlerts } from "@/features/alerts/hooks/useCostAlerts";
import { CostAlertBanner } from "@/features/workspaces/components/CostAlertBanner";
import { cn } from "@/lib/utils";
import { MobileNav } from "./MobileNav";
import { RouteFallback } from "./RouteFallback";
import { Sidebar } from "./Sidebar";
import { SkipToContent } from "./SkipToContent";
import { TopBar } from "./TopBar";
import { MAIN_CONTENT_ID, focusMainContent } from "./main-content-id";

// `children` overrides the routed outlet. WorkspaceLayout uses it to swap the
// page body (fallback, then the route) while keeping ONE AppShell instance
// mounted: remounting the shell per state would throw away the rail's
// collapse preference and any open menu on every workspace resolve. (An
// address that does not resolve leaves the shell for the global bar.)
// Unset, the shell is a plain routed layout element.
export function AppShell({ children }: { children?: ReactNode }) {
  const isMobile = useMediaQuery("(max-width: 767px)");
  const isTablet = useMediaQuery("(max-width: 1023px)");
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [tabletSidebarCollapsed, setTabletSidebarCollapsed] = useState(true);
  const sidebarCollapsed = isTablet ? tabletSidebarCollapsed : desktopSidebarCollapsed;
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const drawerOpenerRef = useRef<HTMLElement | null>(null);
  const resolvedSlug = useLiveWorkspaceSlug(useParams().slug);

  useCostAlerts();

  useEffect(() => {
    if (!isMobile) setMobileSidebarOpen(false);
  }, [isMobile]);

  // Once the drawer has closed, focus goes back to what opened it, or to the
  // new page when a navigation closed it. Decided here, after the drawer's
  // focus trap has let go: the opener was inert while the drawer was open.
  const drawerWasOpen = useRef(false);
  const focusMainAfterDrawer = useRef(false);
  useEffect(() => {
    if (mobileSidebarOpen) {
      drawerWasOpen.current = true;
      return;
    }
    if (!drawerWasOpen.current) return;
    drawerWasOpen.current = false;
    if (focusMainAfterDrawer.current) focusMainContent();
    else drawerOpenerRef.current?.focus();
    focusMainAfterDrawer.current = false;
  }, [mobileSidebarOpen]);

  // Any navigation closes the drawer, whatever inside it started it (a rail
  // link, the workspace switcher, the go-to palette), and the new page takes
  // focus. On a wide screen, focus left on a rail link moves to the new page.
  const { key: locationKey } = useLocation();
  const previousLocationKey = useRef(locationKey);
  useEffect(() => {
    if (previousLocationKey.current === locationKey) return;
    previousLocationKey.current = locationKey;
    if (mobileSidebarOpen) {
      focusMainAfterDrawer.current = true;
      setMobileSidebarOpen(false);
    } else if (document.activeElement?.closest("aside")) {
      focusMainContent();
    }
  }, [locationKey, mobileSidebarOpen]);

  function handleSidebarToggle() {
    if (isTablet) setTabletSidebarCollapsed((collapsed) => !collapsed);
    else setDesktopSidebarCollapsed((collapsed) => !collapsed);
  }

  function openDrawer() {
    drawerOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMobileSidebarOpen(true);
  }

  // Flush: the rail and the bar meet the viewport edges with rules, no gutter
  // around them, no floating panel.
  return (
    <GoToProvider workspace={resolvedSlug}>
      <SkipToContent />
      <div className="flex min-h-screen bg-background">
        <Sidebar
          collapsed={sidebarCollapsed}
          isMobile={isMobile}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
        />
        <div inert={mobileSidebarOpen} className="flex min-w-0 flex-1 flex-col">
          <TopBar isMobile={isMobile} sidebarCollapsed={sidebarCollapsed} onToggleSidebar={handleSidebarToggle} />
          <CostAlertBanner />
          {/* Overflow must stay visible: the shell is window-scrolled, and any
              non-visible overflow would make main the scrollport, detaching
              every sticky descendant. data-page-frame marks the widest a page
              may ever be (gutter as padding): the full-width trend measures it
              to leave the capped column, so nothing down to the page clips. */}
          <main
            id={MAIN_CONTENT_ID}
            tabIndex={-1}
            data-page-frame=""
            className={cn(
              "flex-1 px-[var(--page-gutter)] focus:outline-none",
              // Clears the fixed 64px bottom bar under 768px.
              isMobile ? "pb-[calc(88px+env(safe-area-inset-bottom))]" : "pb-[56px]",
            )}
          >
            <div className="mx-auto flex h-full min-h-0 w-full max-w-[var(--page-shell-max)] flex-col gap-[var(--page-section-gap)] pt-[20px] md:pt-[28px]">
              {/* Boundary inside the chrome: navigating between pages suspends
                  HERE so the rail and the bar stay put while the next page's
                  chunk loads. */}
              <RouteErrorBoundary>
                <Suspense fallback={<RouteFallback />}>{children ?? <Outlet />}</Suspense>
              </RouteErrorBoundary>
            </div>
          </main>
        </div>
        {isMobile ? <MobileNav moreOpen={mobileSidebarOpen} onOpenMore={openDrawer} /> : null}
      </div>
    </GoToProvider>
  );
}
