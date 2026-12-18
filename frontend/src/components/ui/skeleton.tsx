// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

// A calm placeholder (comp 09-estados): hidden for a fast load, then a still
// block on the raised step that breathes a few times and settles.
function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-skeleton rounded-[var(--radius-cap)] bg-surface-2", className)}
      {...props}
    />
  );
}

interface SkeletonRegionProps {
  children?: ReactNode;
  /** What is loading ("Loading the board…"); defaults to the shared "Loading..." label. */
  label?: string;
  className?: string;
}

// Comp 09: a still skeleton first, and after two seconds a sentence saying
// what is loading. A fast load never shows the sentence at all.
const LABEL_DELAY_MS = 2000;

// The placeholders sit in a busy region; the sentence lives in a status region
// beside it, because assistive technology holds back announcements from inside
// a busy region until it is done.
function SkeletonRegion({ children, label, className }: SkeletonRegionProps) {
  const { t } = useTranslation();
  const [labelShown, setLabelShown] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setLabelShown(true), LABEL_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div>
      <div aria-busy="true" className={className}>
        {children}
      </div>
      <p role="status" className={labelShown ? "mt-3 text-small text-muted-foreground" : "sr-only"}>
        {labelShown ? (label ?? t("common.loading")) : null}
      </p>
    </div>
  );
}

export { Skeleton, SkeletonRegion };
