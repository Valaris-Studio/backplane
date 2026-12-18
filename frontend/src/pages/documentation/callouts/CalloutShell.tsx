// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type CalloutVariant =
  | "honest"
  | "important"
  | "what-is-not"
  | "protip"
  | "danger"
  | "future"
  | "code"
  | "screenshot";

interface CalloutShellProps {
  variant: CalloutVariant;
  icon: LucideIcon;
  title?: string;
  // Only a destructive warning takes a state colour (failure); every other
  // kind is told apart by its icon and title, in ink.
  tone?: "failure";
  children: ReactNode;
  className?: string;
}

// An annotation beside the text, on a 1px rule in the control boundary: no
// tinted box, no coloured stripe. The element tree is what the agent export
// reads (aside, then the icon, title and body), so restyle through classes.
export function CalloutShell({
  variant,
  icon: Icon,
  title,
  tone,
  children,
  className,
}: CalloutShellProps) {
  const toneInk = tone === "failure" ? "text-failure" : undefined;

  return (
    <aside
      data-callout={variant}
      className={cn("my-6 max-w-[68ch] border-l border-control py-0.5 pl-4", className)}
    >
      <div className="flex gap-2.5">
        <span aria-hidden className={cn("mt-[5px] shrink-0 text-ink-2", toneInk)}>
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          {title ? (
            <p className={cn("mb-1 font-sans text-body font-semibold text-foreground", toneInk)}>{title}</p>
          ) : null}
          <div className="text-[16px] leading-[25px] text-ink-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul]:list-disc [&_ul]:pl-5">
            {children}
          </div>
        </div>
      </div>
    </aside>
  );
}
