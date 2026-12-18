// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

// role="list" is explicit because WebKit drops the implicit role once list styling is removed.
export function RowList({ className, ...props }: ComponentProps<"ul">) {
  return <ul role="list" className={cn("grid", className)} {...props} />;
}

// Hover (only on rows that hold a control) and keyboard focus both fill the row and lift its rule
// to the 3:1 control boundary, so the state reads by luminance and edge, not hue; the focused
// control keeps its own ring. Children stretch to the row height, so a row-wide link is a row-wide target.
// The height is in px: the root is 14px here, so min-h-11 would compute to 34px.
export function Row({ className, ...props }: ComponentProps<"li">) {
  return (
    <li
      className={cn(
        "grid min-h-[44px] items-stretch border-b border-border transition-colors duration-150 ease-out",
        "has-[a,button]:hover:border-control has-[a,button]:hover:bg-surface-1 has-[:focus-visible]:border-control has-[:focus-visible]:bg-surface-1",
        className,
      )}
      {...props}
    />
  );
}
