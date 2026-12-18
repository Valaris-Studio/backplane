// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode, Ref } from "react";
import { cn } from "@/lib/utils";

// The notice for anything the person should read before going on: set apart by
// a control boundary, in body ink so it keeps full contrast in both themes.
export const cautionStripClassName =
  "rounded-sm bg-surface-1 p-3 text-body text-foreground shadow-[inset_0_0_0_1px_var(--color-control)]";

interface ImportStepLayoutProps {
  children: ReactNode;
  /** Stays in view while the step's content scrolls above it. */
  footer?: ReactNode;
  scrollAreaRef?: Ref<HTMLDivElement>;
  className?: string;
}

export function ImportStepLayout({
  children,
  footer,
  scrollAreaRef,
  className,
}: ImportStepLayoutProps) {
  return (
    <>
      {/* The negative margin gives focus rings room inside the scroll clip. */}
      <div
        ref={scrollAreaRef}
        className={cn(
          "-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1 pb-1",
          className,
        )}
      >
        {children}
      </div>
      {footer && (
        <div className="shrink-0 border-t border-border/60 pt-4">{footer}</div>
      )}
    </>
  );
}
