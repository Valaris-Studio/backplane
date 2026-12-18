// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { getDocGroups, sectionsByGroup, type DocGroupId } from "../routes";
import { useDocumentationCopy } from "../use-documentation-copy";
import { useDocsBasePath } from "../use-docs-base-path";

interface TocSidebarProps {
  currentSlug?: string;
  className?: string;
  onNavigate?: () => void;
}

// An index on a fine left rule; the current page is marked by an ink rule and
// weight, never by a tint alone. Every entry keeps a 2px rule (transparent
// until current) so the text never shifts when the mark moves.
function tocLinkClass(current: boolean) {
  return cn(
    "-ml-px flex min-h-[44px] items-center border-l-2 py-[5px] pr-2 pl-3 text-small transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:block lg:min-h-0",
    current
      ? "border-foreground font-bold text-foreground"
      : "border-transparent text-ink-2 hover:border-control hover:text-foreground",
  );
}

export function TocSidebar({
  currentSlug,
  className,
  onNavigate,
}: TocSidebarProps) {
  const basePath = useDocsBasePath();
  const { copy, locale } = useDocumentationCopy();
  const groups = getDocGroups(locale);
  const onLanding = !currentSlug;

  return (
    <nav
      aria-label={copy.shell.sectionsAriaLabel}
      // The sidebar is taller than the viewport at every locale, so it lives in
      // a scroll container. tabIndex makes that scroll reachable by keyboard
      // (a scrollable region with no focusable ancestor is a WCAG 2.1.1 trap),
      // and the trailing padding stops the last row being sliced flush against
      // the container edge, which read as "the nav ends here".
      tabIndex={0}
      className={cn(
        "flex flex-col gap-5 pb-6 font-sans focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      <ul role="list" className="border-l border-border">
        <li>
          <Link
            to={basePath}
            onClick={onNavigate}
            aria-current={onLanding ? "page" : undefined}
            className={tocLinkClass(onLanding)}
          >
            {copy.shell.startHere}
          </Link>
        </li>
      </ul>
      {groups.map((group) => (
        <TocGroup
          key={group.id}
          groupId={group.id}
          title={group.title}
          locale={locale}
          basePath={basePath}
          currentSlug={currentSlug}
          onNavigate={onNavigate}
        />
      ))}
    </nav>
  );
}

interface TocGroupProps {
  groupId: DocGroupId;
  title: string;
  locale: string;
  basePath: string;
  currentSlug?: string;
  onNavigate?: () => void;
}

function TocGroup({
  groupId,
  title,
  locale,
  basePath,
  currentSlug,
  onNavigate,
}: TocGroupProps) {
  const sections = sectionsByGroup(groupId, locale);

  return (
    <div>
      {/* h2: on the landing it follows the page's h1, and a section's own
          h1 comes after the contents; h3 here skipped a level. */}
      <h2 className="mb-1.5 font-sans text-fine font-semibold text-muted-foreground">
        {title}
      </h2>
      <ul role="list" className="border-l border-border">
        {sections.map((section) => {
          const active = section.slug === currentSlug;
          return (
            <li key={section.slug}>
              <Link
                to={`${basePath}/${section.slug}`}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={tocLinkClass(active)}
              >
                {section.title}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
