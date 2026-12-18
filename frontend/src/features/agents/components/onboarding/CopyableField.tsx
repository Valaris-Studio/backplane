// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";

// A read-only value with a copy-to-clipboard affordance. Shared by the launch
// wizard (create flow) and RunnerLaunchPanel (existing-runner flow) so the
// api-key / launch-command surface is identical wherever a runner is launched.
export function CopyableField({
  label,
  value,
  testid,
  mono,
  copyName,
}: {
  label?: string;
  value: string;
  testid?: string;
  mono?: boolean;
  /** What the copy button copies, for its accessible name when several sit on one screen. */
  copyName?: string;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const copiedSuccessfully = await copyTextToClipboard(value);
    if (!copiedSuccessfully) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const name = copyName ?? label;
  return (
    <div className="grid gap-[6px]">
      {label ? (
        <span className="text-small font-semibold text-foreground">{label}</span>
      ) : null}
      <div className="flex items-stretch gap-[6px]">
        <code
          className={cn(
            "flex min-h-[36px] flex-1 items-center overflow-x-auto whitespace-pre rounded-[var(--radius-cap)] border border-border bg-surface-1 px-[12px] py-[7px] text-small text-foreground",
            mono ? "font-mono" : "font-data",
          )}
          data-testid={testid}
        >
          {value}
        </code>
        <Button
          variant="outline"
          size="icon"
          onClick={copy}
          className="shrink-0"
          aria-label={name ? t("runner.launchWizard.copyNamed", { name }) : t("common.copy")}
        >
          {copied ? (
            <Check aria-hidden="true" className="text-live motion-safe:animate-pop-in" />
          ) : (
            <Copy aria-hidden="true" />
          )}
        </Button>
      </div>
    </div>
  );
}
