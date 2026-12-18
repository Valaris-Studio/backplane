// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { CopyableField } from "./CopyableField";

// One step of launching a runner: what it is, the command to copy, and what it does.
export function CommandBlock({
  title,
  command,
  commandTestId,
  hint,
  testid,
}: {
  title: string;
  command: string;
  commandTestId: string;
  hint: ReactNode;
  testid?: string;
}) {
  return (
    <section data-testid={testid} className="grid gap-[8px] border-t border-border pt-[14px]">
      <h3 className="text-body font-semibold text-foreground">{title}</h3>
      <CopyableField value={command} testid={commandTestId} mono copyName={title} />
      <p className="max-w-[68ch] text-small text-ink-2">{hint}</p>
    </section>
  );
}
