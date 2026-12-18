// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
// Direct path: the signal index would pull every primitive (and prose.css) into each Stat consumer.
import { Figure } from "@/components/signal/Figure";

// No face here: Figure picks it from the value (integers in the data face, decimals and currency in the UI face).
const statValueVariants = cva("font-bold leading-tight text-foreground", {
  variants: {
    size: {
      sm: "text-figure",
      md: "text-[15px]/[20px]",
      lg: "text-section",
    },
  },
  defaultVariants: {
    size: "sm",
  },
});

export interface StatProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof statValueVariants> {
  label: React.ReactNode;
  value: React.ReactNode;
  icon?: React.ReactNode;
}

// A figure and its label, inline, the way a totals line reads ("7 runs").
// Never a hero metric: the sizes are compact steps, not display sizes.
const Stat = React.forwardRef<HTMLDivElement, StatProps>(
  ({ label, value, icon, size, className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("inline-flex items-baseline gap-1.5", className)}
      {...props}
    >
      {icon && (
        <span className="inline-flex shrink-0 items-center self-center text-muted-foreground [&_svg]:size-[14px]">
          {icon}
        </span>
      )}
      <Figure className={statValueVariants({ size })}>{value}</Figure>
      <span className="text-small text-ink-2">{label}</span>
    </div>
  ),
);
Stat.displayName = "Stat";

export { Stat, statValueVariants };
