// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Suspense, useState } from "react";
import { Outlet } from "react-router-dom";
import { ChevronDown, Menu } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/hooks/use-media-query";
import { PageHeader } from "@/components/layout/PageHeader";
import { RouteFallback } from "@/components/layout/RouteFallback";
import { TocSidebar } from "@/pages/documentation/shell/TocSidebar";
import { useCurrentDocumentationSlug } from "@/pages/documentation/use-current-documentation-slug";
import { useDocumentationCopy } from "@/pages/documentation/use-documentation-copy";

const DESKTOP_BREAKPOINT = "(min-width: 1024px)";

// The documentation frame, shared by the workspace route (inside the app
// shell, which owns the main landmark) and the standalone one. The landing
// carries the page title; a section's own paper carries its title.
export function DocumentationPage() {
  const isDesktop = useMediaQuery(DESKTOP_BREAKPOINT);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { copy } = useDocumentationCopy();
  const currentSlug = useCurrentDocumentationSlug();

  return (
    <div className="space-y-[var(--page-section-gap)]">
      {currentSlug ? null : (
        <PageHeader title={copy.shell.title} description={<p>{copy.shell.description}</p>} />
      )}

      <div className={cn("flex", isDesktop ? "flex-row gap-12" : "flex-col gap-6")}>
        {isDesktop ? (
          <aside className="w-[260px] shrink-0" aria-label={copy.shell.tableOfContentsAriaLabel}>
            <div
              data-toc-scroll
              className="scroll-fade-bottom sticky top-[calc(var(--topbar-height)+1.5rem)] max-h-[calc(100vh-var(--topbar-height)-3rem)] overflow-y-auto pr-2"
            >
              <TocSidebar currentSlug={currentSlug} />
            </div>
          </aside>
        ) : (
          <MobileTocDropdown
            currentSlug={currentSlug}
            tableOfContentsLabel={copy.shell.tableOfContents}
            open={mobileOpen}
            onToggle={() => setMobileOpen((prev) => !prev)}
            onNavigate={() => setMobileOpen(false)}
          />
        )}

        <div className="min-w-0 flex-1">
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

interface MobileTocDropdownProps {
  currentSlug?: string;
  tableOfContentsLabel: string;
  open: boolean;
  onToggle: () => void;
  onNavigate: () => void;
}

function MobileTocDropdown({
  currentSlug,
  tableOfContentsLabel,
  open,
  onToggle,
  onNavigate,
}: MobileTocDropdownProps) {
  return (
    <div className="border-y border-border">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-sm text-body font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-center gap-2">
          <Menu className="size-4 text-ink-2" aria-hidden />
          {tableOfContentsLabel}
        </span>
        <ChevronDown
          className={cn(
            "size-4 text-muted-foreground transition-transform duration-200 ease-out-expo",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      {open ? (
        <div
          data-toc-scroll
          className="scroll-fade-bottom max-h-[70vh] overflow-y-auto border-t border-border pt-4"
        >
          <TocSidebar currentSlug={currentSlug} onNavigate={onNavigate} />
        </div>
      ) : null}
    </div>
  );
}
