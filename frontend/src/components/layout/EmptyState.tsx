// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { LucideIcon } from "lucide-react";
import { RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  /** Names what is missing, failed or out of reach. */
  title: ReactNode;
  /** One sentence: why, or what to do. */
  description: ReactNode;
  /** The one primary action. */
  action?: ReactNode;
  /** An optional, quieter second way out (a quiet button or a link). */
  secondaryAction?: ReactNode;
  /** `error` announces itself and, given `onRetry`, offers Retry as the primary action. */
  variant?: "empty" | "error";
  onRetry?: () => void;
  /** Holds Retry while the retry is running. */
  retrying?: boolean;
  /** The heading's level in the page outline; 2 unless the state sits inside a section. */
  headingLevel?: 2 | 3;
  /** Accepted so existing callers compile; an empty state draws no icon tile. */
  icon?: LucideIcon;
  className?: string;
}

// The one shape for empty, error and no-access states (comp 09-estados): a
// heading, one sentence, one primary action and an optional quieter second.
export function EmptyState({
  title,
  description,
  action,
  secondaryAction,
  variant = "empty",
  onRetry,
  retrying = false,
  headingLevel = 2,
  className,
}: EmptyStateProps) {
  const { t } = useTranslation();
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const primary =
    action ??
    (variant === "error" && onRetry ? (
      <Button onClick={onRetry} disabled={retrying}>
        <RefreshCw aria-hidden="true" />
        {t("emptyState.retry")}
      </Button>
    ) : null);

  return (
    <section
      data-variant={variant}
      role={variant === "error" ? "alert" : undefined}
      className={cn("flex flex-col items-start gap-2.5 py-8", className)}
    >
      <Heading className="font-display text-[17px]/[23px] font-semibold text-foreground">{title}</Heading>
      <p className="max-w-[44ch] text-body text-ink-2">{description}</p>
      {primary || secondaryAction ? (
        <div className="mt-1.5 flex flex-wrap gap-2">
          {primary}
          {secondaryAction}
        </div>
      ) : null}
    </section>
  );
}
