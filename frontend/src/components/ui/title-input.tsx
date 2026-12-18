// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as React from "react";
import { cn } from "@/lib/utils";

// Notion-style always-editable title: the input IS the visible heading — no
// box, no edit-mode switch. Swapping an <h2> for an input on click would drop
// the caret where the user clicked and complicate focus/accessibility; a
// borderless input gets the heading look with none of that. Typography
// mirrors SheetTitle so the title reads as the sheet's h2. Keyboard focus is a
// 2px rule under the heading: a ring box would read as a different control.
const TitleInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    type="text"
    className={cn(
      "w-full bg-transparent font-display text-[24px]/[30px] font-semibold tracking-[-0.012em] text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:shadow-[0_2px_0_0_var(--color-ring)]",
      className,
    )}
    {...props}
  />
));
TitleInput.displayName = "TitleInput";

export { TitleInput };
