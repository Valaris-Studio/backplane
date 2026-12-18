// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { Clock } from "lucide-react";
import { CalloutShell } from "./CalloutShell";

interface FutureStateProps {
  title?: string;
  children: ReactNode;
  className?: string;
}

export function FutureState({ title, children, className }: FutureStateProps) {
  return (
    <CalloutShell
      variant="future"
      icon={Clock}
      title={title}
      className={className}
    >
      {children}
    </CalloutShell>
  );
}
