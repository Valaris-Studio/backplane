// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, type ReactNode } from "react";
import { SectionHeading } from "@/components/signal";
import { cn } from "@/lib/utils";

interface SettingsSectionProps {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Lets a control inside the section take the title as its accessible name. */
  headingId?: string;
  children?: ReactNode;
  className?: string;
}

// The scroll margin keeps a section jumped to by its anchor clear of the sticky top bar; the
// section takes programmatic focus after a jump so keyboard navigation starts there.
export function SettingsSection({
  id,
  title,
  description,
  actions,
  headingId,
  children,
  className,
}: SettingsSectionProps) {
  const generatedHeadingId = useId();
  const titleId = headingId ?? generatedHeadingId;

  return (
    <section
      id={id}
      aria-labelledby={titleId}
      tabIndex={-1}
      className={cn(
        "scroll-mt-[calc(var(--topbar-height,3.5rem)+1.5rem)] space-y-4 focus:outline-none",
        className,
      )}
    >
      <SectionHeading id={titleId} title={title} actions={actions} />
      {description ? <div className="max-w-[68ch] text-body text-ink-2">{description}</div> : null}
      {children}
    </section>
  );
}
