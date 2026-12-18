// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// The shared tag shape used across list views (members, git repos, channels):
// a quiet word inside a fine boundary. A state tint colours the word with the
// state's ink; a bespoke `className` still overrides (e.g. data-color tokens).
const pillVariants = cva(
  "inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border border-border px-1.5 py-px text-fine font-medium leading-tight",
  {
    variants: {
      tint: {
        none: "text-ink-2",
        primary: "font-semibold text-primary",
        muted: "text-muted-foreground",
        secondary: "text-ink-2",
        info: "font-semibold text-info",
        success: "font-semibold text-live",
        warning: "font-semibold text-waiting",
      },
    },
    defaultVariants: {
      tint: "none",
    },
  },
);

export interface PillProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof pillVariants> {}

const Pill = React.forwardRef<HTMLSpanElement, PillProps>(
  ({ className, tint, ...props }, ref) => (
    <span ref={ref} className={cn(pillVariants({ tint }), className)} {...props} />
  ),
);
Pill.displayName = "Pill";

export { Pill, pillVariants };
