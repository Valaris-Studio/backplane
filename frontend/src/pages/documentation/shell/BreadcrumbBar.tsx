// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDocumentationCopy } from "../use-documentation-copy";

interface BreadcrumbBarProps {
  rootHref: string;
  currentTitle: string;
  className?: string;
}

export function BreadcrumbBar({
  rootHref,
  currentTitle,
  className,
}: BreadcrumbBarProps) {
  const { copy } = useDocumentationCopy();

  return (
    <nav
      aria-label={copy.shell.breadcrumbAriaLabel}
      className={cn(
        "flex min-w-0 items-center gap-1.5 text-small text-ink-2",
        className,
      )}
    >
      <Link
        to={rootHref}
        className="shrink-0 rounded-sm underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:text-foreground hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {copy.shell.breadcrumbRoot}
      </Link>
      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span aria-current="page" className="min-w-0 truncate font-medium text-foreground">
        {currentTitle}
      </span>
    </nav>
  );
}
