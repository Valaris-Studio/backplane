// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Row, RowList, SectionHeading } from "@/components/signal";
import {
  LANDING_FEATURED_SLUG,
  findSection,
  getDocGroups,
  sectionsByGroup,
  type DocGroupId,
} from "./routes";
import { useDocumentationCopy } from "./use-documentation-copy";
import { useDocsBasePath } from "./use-docs-base-path";

// 44px touch targets on a phone, the comps' 40px rows from the small breakpoint up.
const ROW_LINK =
  "flex min-h-[44px] items-center rounded-sm px-1 text-body text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[40px]";

export function DocumentationLanding() {
  const basePath = useDocsBasePath();
  const { copy, locale } = useDocumentationCopy();
  const featured = findSection(LANDING_FEATURED_SLUG, locale);
  const groups = getDocGroups(locale);

  return (
    <div className="space-y-10">
      <div className="max-w-[68ch] space-y-2">
        <p className="text-lead font-medium text-pretty text-foreground">{copy.landing.title}</p>
        <p className="text-body text-pretty text-ink-2">{copy.landing.description}</p>
      </div>

      {featured ? (
        <Link
          to={`${basePath}/${featured.slug}`}
          className="block max-w-[780px] border-y border-border px-1 py-3 transition-colors duration-150 ease-out hover:border-control hover:bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {/* Where to start is part of the link's own words, not a label above it. */}
          <span className="flex items-center gap-2 text-row font-semibold text-foreground">
            {copy.landing.featuredLink.replace("{{title}}", featured.title)}
            <ArrowRight className="size-4 shrink-0 text-ink-2" aria-hidden />
          </span>
          <span className="mt-0.5 block text-small text-ink-2">{copy.landing.featuredDescription}</span>
        </Link>
      ) : null}

      <div className="grid gap-x-12 gap-y-9 md:grid-cols-2">
        {groups.map((group) => (
          <LandingGroup key={group.id} groupId={group.id} title={group.title} locale={locale} basePath={basePath} />
        ))}
      </div>
    </div>
  );
}

function LandingGroup({
  groupId,
  title,
  locale,
  basePath,
}: {
  groupId: DocGroupId;
  title: string;
  locale: string;
  basePath: string;
}) {
  const headingId = useId();
  const sections = sectionsByGroup(groupId, locale);

  return (
    <section aria-labelledby={headingId} className="min-w-0">
      <SectionHeading as="h2" id={headingId} title={title} count={sections.length} />
      <RowList>
        {sections.map((section) => (
          <Row key={section.slug} className="min-h-[44px] sm:min-h-[40px]">
            <Link to={`${basePath}/${section.slug}`} className={ROW_LINK}>
              {section.title}
            </Link>
          </Row>
        ))}
      </RowList>
    </section>
  );
}
