// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { CalloutShell } from "./CalloutShell";

interface ImportantNoteProps {
  title?: string;
  children: ReactNode;
  className?: string;
}

export function ImportantNote({ title, children, className }: ImportantNoteProps) {
  return (
    <CalloutShell
      variant="important"
      icon={AlertCircle}
      title={title}
      className={className}
    >
      {children}
    </CalloutShell>
  );
}
