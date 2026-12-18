// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

interface AdvancedSectionProps {
  title: string;
  hint?: string;
  /** Render expanded on first mount (e.g. when the section has unsaved attention). */
  defaultOpen?: boolean;
  children: ReactNode;
}

// A progressive-disclosure wrapper: collapses rarely-touched power-user config
// (rate limits, budget, key rotation, raw DSL) behind one click so the default
// view stays focused on the 20% that matters. Everything stays reachable: this
// hides, never removes.
export function AdvancedSection({ title, hint, defaultOpen = false, children }: AdvancedSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  return (
    <section className="border-b border-border">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={contentId}
        className="flex min-h-[44px] w-full flex-wrap items-center gap-x-2.5 gap-y-0.5 border-t border-border py-2 text-left transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {open ? (
          <ChevronDown className="h-4 w-4 text-ink-2" aria-hidden />
        ) : (
          <ChevronRight className="h-4 w-4 text-ink-2" aria-hidden />
        )}
        <span className="font-display text-section font-semibold text-foreground">{title}</span>
        {hint ? <span className="text-small font-normal text-ink-2">{hint}</span> : null}
      </button>
      {open ? (
        <div id={contentId} className="space-y-10 pb-8 pt-4">
          {children}
        </div>
      ) : null}
    </section>
  );
}
