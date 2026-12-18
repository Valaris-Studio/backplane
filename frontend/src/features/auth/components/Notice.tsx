// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { Lamp } from "@/components/signal";
import { cn } from "@/lib/utils";

type NoticeKind = "failure" | "waiting";

// A sentence that carries a state: the lamp gives its shape, so it never rests
// on colour alone. A failure is also written in the failure ink and announced
// as an alert; a caution ("waiting on you") keeps the ink and lets the lamp
// speak. Under a field, give it an id and point the field's aria-describedby
// at it.
export function Notice({
  kind = "failure",
  role,
  id,
  testId,
  children,
  className,
}: {
  kind?: NoticeKind;
  role?: "alert" | "note" | "status";
  id?: string;
  testId?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      id={id}
      data-testid={testId}
      role={role ?? (kind === "failure" ? "alert" : undefined)}
      className={cn(
        "flex items-start gap-2 text-body text-pretty",
        kind === "failure" ? "text-failure" : "text-foreground",
        className,
      )}
    >
      <Lamp kind={kind} className="mt-[0.4em]" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}
