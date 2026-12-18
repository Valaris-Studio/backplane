// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Link, type LinkProps } from "react-router-dom";
import { cn } from "@/lib/utils";
import { BrandLogo } from "./BrandLogo";
import { PRODUCT_NAME } from "./product-name";

// The way home from anywhere: mark plus name, or the mark alone where the
// rail is collapsed (the link keeps the name as its accessible label).
export function BrandMark({ compact = false, className, onClick }: {
  compact?: boolean;
  className?: string;
  onClick?: LinkProps["onClick"];
}) {
  return (
    <Link
      to="/"
      onClick={onClick}
      aria-label={compact ? PRODUCT_NAME : undefined}
      className={cn(
        "inline-flex min-h-[44px] min-w-0 items-center gap-[10px] rounded-sm font-display text-[16px] font-bold tracking-[-0.01em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <BrandLogo alt="" className="size-[22px] shrink-0 object-contain" />
      {compact ? null : <span className="truncate">{PRODUCT_NAME}</span>}
    </Link>
  );
}
