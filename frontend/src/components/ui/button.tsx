// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// "Not available" is a quiet neutral (comp `.btn.apagado`), never a dimmed
// version of the action's colour, which reads as a weaker "go". Disabled
// buttons keep pointer events so the not-allowed cursor shows; Tailwind emits
// the disabled variants after hover, so they also win over every hover fill.
const QUIET_WHEN_UNAVAILABLE =
  "disabled:border-transparent disabled:bg-surface-3 disabled:text-muted-foreground aria-disabled:border-transparent aria-disabled:bg-surface-3 aria-disabled:text-muted-foreground";
const MUTED_INK_WHEN_UNAVAILABLE = "disabled:text-muted-foreground aria-disabled:text-muted-foreground";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-cap)] text-[13.5px] font-bold tracking-[-0.005em] transition-[background-color,border-color,color,box-shadow,opacity] duration-150 ease-out-expo focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed aria-disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-[16px] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: `bg-primary text-primary-foreground hover:bg-primary/90 ${QUIET_WHEN_UNAVAILABLE}`,
        destructive: `bg-destructive-fill text-failure-fill-foreground hover:bg-destructive-fill/90 ${QUIET_WHEN_UNAVAILABLE}`,
        // Quiet actions are bounded at control contrast (3:1), never filled.
        outline: `border border-control bg-transparent text-foreground hover:bg-accent hover:text-accent-foreground ${QUIET_WHEN_UNAVAILABLE}`,
        secondary: `bg-secondary text-secondary-foreground hover:bg-accent hover:text-accent-foreground ${QUIET_WHEN_UNAVAILABLE}`,
        ghost: `text-ink-2 enabled:hover:bg-accent enabled:hover:text-accent-foreground ${MUTED_INK_WHEN_UNAVAILABLE}`,
        link: `text-foreground underline decoration-control decoration-1 underline-offset-4 enabled:hover:decoration-current ${MUTED_INK_WHEN_UNAVAILABLE}`,
        surface: `border border-control bg-surface-1 text-foreground hover:bg-surface-2 ${QUIET_WHEN_UNAVAILABLE}`,
      },
      size: {
        default: "h-[var(--control-height-md)] px-3.5 pointer-coarse:min-h-[44px]",
        sm: "h-[var(--control-height-sm)] px-2.5 text-[12.5px] pointer-coarse:min-h-[44px]",
        lg: "h-[var(--control-height-lg)] px-5 text-body pointer-coarse:min-h-[44px]",
        icon: "h-[var(--control-height-md)] w-[var(--control-height-md)] pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return (
      <button
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
