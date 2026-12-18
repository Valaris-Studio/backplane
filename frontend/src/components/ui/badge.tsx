// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Lamp, type LampKind } from "@/components/signal";
import { cn } from "@/lib/utils";

// Exported so pills that hand-roll the badge geometry (BoardLoopStatusChip is
// a <button> with its own focus ring, so it cannot BE a Badge) consume the same
// token instead of re-typing the literal. Both sizes sit on the 12px floor.
export const BADGE_SIZE_MD = "text-[12.5px]";
export const BADGE_SIZE_SM = "text-fine";

const badgeVariants = cva(
  // whitespace-nowrap + shrink-0: a label is a single state word or count, so
  // breaking it across lines reads as a rendering fault rather than as text.
  // nowrap alone still lets an overflowing flex row squeeze the label below
  // its intrinsic width and clip it; containers wrap BETWEEN badges instead.
  // The size literal lives only in the `size` variant, so a size choice can
  // never be half-overridden by a leftover base class.
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] border leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
  {
    variants: {
      // A status is a word, not a pill: neutral variants are quiet text with
      // at most a fine boundary; status variants are the state's ink at 600.
      variant: {
        default: "border-border px-1.5 py-px font-semibold text-foreground",
        secondary: "border-transparent font-medium text-muted-foreground",
        outline: "border-border px-1.5 py-px font-medium text-ink-2",
        success: "border-transparent font-semibold text-live",
        warning: "border-transparent font-semibold text-waiting",
        destructive: "border-transparent font-semibold text-failure",
        info: "border-transparent font-semibold text-info",
      },
      size: {
        md: BADGE_SIZE_MD,
        sm: BADGE_SIZE_SM,
      },
    },
    defaultVariants: {
      variant: "default",
      size: "md",
    },
  },
);

type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>["variant"]>;

// Success is the live family in ink, but its words are outcomes (resolved,
// approved, completed), so its shape is the check, not the in-progress plane.
const LAMP_BY_VARIANT: Partial<Record<BadgeVariant, LampKind>> = {
  success: "done",
  warning: "waiting",
  destructive: "failure",
};

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {
  /** Overrides the variant's lamp, or `false` for none. */
  lamp?: LampKind | false;
}

function hasOwnGlyph(children: React.ReactNode) {
  return React.Children.toArray(children).some((child) => React.isValidElement(child));
}

function Badge({ className, variant, size, lamp, children, ...props }: BadgeProps) {
  // A caller that already draws a glyph keeps it as the shape; stacking a lamp
  // in front would show two shapes for one state.
  const lampKind =
    lamp === false
      ? undefined
      : (lamp ?? (hasOwnGlyph(children) ? undefined : LAMP_BY_VARIANT[variant ?? "default"]));

  return (
    <div className={cn(badgeVariants({ variant, size }), className)} {...props}>
      {lampKind ? <Lamp kind={lampKind} className="text-current" /> : null}
      {children}
    </div>
  );
}

export { Badge, badgeVariants };
