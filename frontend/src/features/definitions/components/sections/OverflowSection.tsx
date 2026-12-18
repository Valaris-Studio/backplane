// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";

interface OverflowSectionProps {
  overflow: Record<string, unknown>;
}

function formatKey(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function OverflowEntry({ label, value }: { label: string; value: unknown }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="border-b border-border">
      <button
        type="button"
        aria-expanded={open}
        className="flex min-h-[44px] w-full items-center justify-between rounded-sm text-left text-body font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        onClick={() => setOpen(!open)}
      >
        {label}
        <ChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 text-ink-2 transition-transform duration-150 ease-out ${open ? "" : "-rotate-90"}`}
        />
      </button>
      {open && (
        <pre className="mb-3 overflow-x-auto rounded-[var(--radius-sm)] bg-surface-1 px-4 py-3 font-mono text-xs text-ink-2">
          {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
        </pre>
      )}
    </div>
  );
}

export function OverflowSection({ overflow }: OverflowSectionProps) {
  const { t } = useTranslation();
  const entries = Object.entries(overflow);

  if (entries.length === 0) return null;

  return (
    <div className="space-y-3">
      <p className="text-[13px] leading-5 text-ink-2">
        {t("definitions.hints.overflow")}
      </p>
      <div className="border-t border-border">
        {entries.map(([key, value]) => (
          <OverflowEntry key={key} label={formatKey(key)} value={value} />
        ))}
      </div>
    </div>
  );
}
