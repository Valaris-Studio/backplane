// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface ReadingPageProps {
  children: ReactNode;
  margin?: ReactNode;
  marginLabel?: string;
  className?: string;
}

// The layout follows the width ReadingPage is given (a page, a sheet, a panel), not the viewport, so the
// wrapper is a size container. The margin sits beside the paper from 880px: a 210px margin and a 40px gap
// still leave the paper a 30em reading measure inside its padding. Below that it stacks under the paper.
// From 1064px the grid is the comp's: a 700px paper, a 64px gap and a 300px margin.
export function ReadingPage({ children, margin, marginLabel, className }: ReadingPageProps) {
  return (
    <div className="@container/reading">
      <div
        className={cn(
          "grid grid-cols-[minmax(0,700px)] items-start justify-center gap-x-[40px] gap-y-[40px]",
          margin &&
            "@min-[880px]/reading:grid-cols-[minmax(0,700px)_minmax(210px,300px)] @min-[1064px]/reading:gap-x-[64px]",
          className,
        )}
      >
        <article className="min-w-0 rounded-xl bg-paper px-[20px] pt-[32px] pb-[40px] text-foreground shadow-[0_1px_0_var(--color-paper-rule),0_14px_34px_-22px_color-mix(in_oklab,var(--color-brand-950)_35%,transparent)] @min-[560px]/reading:px-[40px] @min-[560px]/reading:pt-[40px] @min-[560px]/reading:pb-[48px] @min-[760px]/reading:px-[56px] @min-[760px]/reading:pt-[44px] @min-[760px]/reading:pb-[56px]">
          {children}
        </article>
        {margin && (
          <aside
            aria-label={marginLabel}
            className="grid min-w-0 content-start gap-y-[30px] @min-[880px]/reading:sticky @min-[880px]/reading:top-[36px] @min-[880px]/reading:pt-[44px]"
          >
            {margin}
          </aside>
        )}
      </div>
    </div>
  );
}
