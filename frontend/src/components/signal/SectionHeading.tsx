// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Figure } from "./Figure";

type HeadingLevel = "h1" | "h2" | "h3" | "h4" | "h5" | "h6";

interface SectionHeadingProps {
  title: ReactNode;
  count?: number | string;
  countLabel?: ReactNode;
  actions?: ReactNode;
  as?: HeadingLevel;
  id?: string;
  className?: string;
}

// A div, not a <header>: outside a sectioning element <header> becomes the page banner landmark.
// countLabel breaks the count down in words; as its own flex item it wraps under the title when space runs out.
export function SectionHeading({
  title,
  count,
  countLabel,
  actions,
  as: Heading = "h2",
  id,
  className,
}: SectionHeadingProps) {
  return (
    <div className={cn("flex flex-wrap items-baseline gap-x-[10px] gap-y-[4px] border-b border-border pb-[10px]", className)}>
      {/* A heading with an id is the target of in-page links ("skip to", section indexes, status clauses):
          tabIndex -1 lets the link move focus to it without adding it to the Tab order. */}
      <Heading
        id={id}
        tabIndex={id ? -1 : undefined}
        className="rounded-sm font-display text-section font-semibold tracking-[-0.005em] text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        {title}
      </Heading>
      {count !== undefined && <Figure className="text-figure text-muted-foreground">{count}</Figure>}
      {countLabel && <span className="min-w-0 text-small text-ink-2">{countLabel}</span>}
      {actions && (
        <div className="ml-auto flex flex-wrap items-center gap-x-[14px] gap-y-[4px] text-small text-ink-2">{actions}</div>
      )}
    </div>
  );
}
