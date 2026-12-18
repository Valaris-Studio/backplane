// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { Shield } from "lucide-react";
import { CalloutShell } from "./CalloutShell";

interface DangerZoneProps {
  title?: string;
  children: ReactNode;
  className?: string;
}

export function DangerZone({ title, children, className }: DangerZoneProps) {
  return (
    <CalloutShell
      variant="danger"
      icon={Shield}
      title={title}
      tone="failure"
      className={className}
    >
      {children}
    </CalloutShell>
  );
}
