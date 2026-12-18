// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import type { ReactNode, Ref } from "react";

// Where the actions join the title's row (comp 06); in px, as media queries
// read rem against the browser's 16px, not the app's 14px root.
const ACTIONS_BESIDE_TITLE_QUERY = "(min-width: 768px)";

interface PageHeaderProps {
  title: ReactNode;
  /** Makes the title a programmatic focus target, e.g. when the focused control it replaced is gone. */
  titleRef?: Ref<HTMLHeadingElement>;
  description?: ReactNode;
  /** The status sentence ("el parte") under the title. */
  status?: ReactNode;
  /** Accepted so existing callers compile; never rendered (no eyebrows above headings). */
  eyebrow?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
  /**
   * One-line bar: title left, actions right; the description is dropped.
   * For board tabs, where the surrounding chrome (board header + tab nav)
   * already says where you are and every vertical pixel belongs to the content.
   */
  slim?: boolean;
  className?: string;
}

// No box. From 768px the title sits with the actions to its right and the
// description and status sentence below both; on a phone the state reads first
// (title, description, status) and the actions come after it (comp 06). Reading
// and Tab order follow the screen at both widths with no CSS order: the one copy
// of the actions is rendered where it is seen, chosen by a media query, so it
// keeps its React slot and only the text block moves between widths. Nothing
// is ever clipped: the title and the description wrap at every width, and from
// 768px the actions still drop under the title when the two no longer fit (the
// title keeps a 336px basis). The actions are capped at the header's width, so
// a row of several actions wraps among themselves.
export function PageHeader({
  title,
  titleRef,
  description,
  status,
  actions,
  compact = false,
  slim = false,
  className,
}: PageHeaderProps) {
  const actionsBesideTitle = useMediaQuery(ACTIONS_BESIDE_TITLE_QUERY);
  if (slim) {
    return (
      <header className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2", className)}>
        <div className="flex min-w-0 grow flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1
            ref={titleRef}
            tabIndex={titleRef ? -1 : undefined}
            className="min-w-0 break-words font-display text-[15px]/[20px] font-semibold text-foreground"
          >
            {title}
          </h1>
          {status ? <div className="min-w-0">{status}</div> : null}
        </div>
        {actions ? <div className="flex min-w-0 max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
    );
  }

  const stateBlock =
    description || status ? (
      // Its own full-width line; the negative margin cancels the 9px gap after
      // the title, so the description keeps its 3px under it.
      <div className="-mt-3 min-w-0 basis-full">
        {description ? (
          typeof description === "string" ? (
            <p className="mt-1 max-w-[70ch] break-words text-pretty text-small text-ink-2">{description}</p>
          ) : (
            <div className="mt-1 max-w-[70ch] break-words text-pretty text-small text-ink-2">{description}</div>
          )
        ) : null}
        {status ? <div className="mt-2.5">{status}</div> : null}
      </div>
    ) : null;

  return (
    <header className={cn("flex flex-wrap items-start justify-between gap-x-6 gap-y-3", className)}>
      <h1
        ref={titleRef}
        tabIndex={titleRef ? -1 : undefined}
        className={cn(
          "min-w-0 grow basis-[24rem] break-words font-display font-semibold text-balance text-foreground",
          compact ? "text-[24px]/[30px] tracking-[-0.012em]" : "text-title tracking-[-0.015em]",
        )}
      >
        {title}
      </h1>
      {actionsBesideTitle ? null : stateBlock}
      {actions ? <div className="flex min-w-0 max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      {actionsBesideTitle ? stateBlock : null}
    </header>
  );
}
