// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  useDocumentationSectionEyebrow,
  useDocumentationSectionTitle,
} from "../section-title-context";
import {
  localizeDocumentationNode,
  useDocumentationSectionTranslations,
} from "../section-localization";
import "../reading.css";

interface SectionPageProps {
  title: string;
  eyebrow?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}

// A documentation section is a reading page: the paper surface, the group it
// belongs to as a quiet origin line in sentence case, the title in the display
// voice, then the body in the reading voice (reading.css). The element tree is
// what the agent export turns into markdown, so restyle through classes only.
export function SectionPage({
  title,
  eyebrow,
  children,
  className,
  bodyClassName,
}: SectionPageProps) {
  const localizedTitle = useDocumentationSectionTitle(title);
  const localizedEyebrow = useDocumentationSectionEyebrow(eyebrow);
  const translations = useDocumentationSectionTranslations();
  const localizedChildren = useMemo(
    () => localizeDocumentationNode(children, translations),
    [children, translations],
  );

  return (
    <article
      className={cn(
        "min-w-0 max-w-[780px] rounded-xl bg-paper px-5 pt-8 pb-10 text-foreground shadow-[0_1px_0_var(--color-paper-rule),0_14px_34px_-22px_color-mix(in_oklab,var(--color-brand-950)_35%,transparent)] sm:px-10 sm:pt-10 sm:pb-12 lg:px-14 lg:pt-11 lg:pb-14",
        className,
      )}
    >
      <header>
        {localizedEyebrow ? (
          <p className="text-small text-ink-2">{localizedEyebrow}</p>
        ) : null}
        <h1 className="mt-[14px] font-display text-title font-semibold tracking-[-0.015em] text-balance text-foreground first:mt-0 sm:text-[32px] sm:leading-[38px]">
          {localizedTitle}
        </h1>
      </header>
      {/* Content tables carry their own uppercase header classes; these
          variants outrank them so every table reads in sentence case. */}
      <div
        className={cn(
          "doc-reading mt-7 [&_th]:normal-case [&_th]:tracking-normal [&_thead_tr]:border-control",
          bodyClassName,
        )}
      >
        {localizedChildren}
      </div>
    </article>
  );
}
