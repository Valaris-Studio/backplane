// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { LAMP_TONE, Lamp, type LampKind } from "./Lamp";

interface StatusLabelProps {
  kind: LampKind;
  children: ReactNode;
  className?: string;
}

export function StatusLabel({ kind, children, className }: StatusLabelProps) {
  return (
    <span
      data-status={kind}
      className={cn(
        "inline-flex items-center gap-[0.55em] font-semibold",
        LAMP_TONE[kind],
        kind === "idle" && "font-medium",
        className,
      )}
    >
      <Lamp kind={kind} />
      <span>{children}</span>
    </span>
  );
}
