// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface WizardStep {
  id: string;
  label: string;
}

// The one step indicator both wizards (MCP connection, runner launch) render.
// Extracted after the two local copies drifted apart on a11y (aria-label,
// aria-hidden arrows) and typography — one implementation, no drift.
export function WizardSteps({
  steps,
  currentIndex,
  "aria-label": ariaLabel,
}: {
  steps: WizardStep[];
  currentIndex: number;
  "aria-label": string;
}) {
  return (
    <ol
      aria-label={ariaLabel}
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-fine"
    >
      {steps.map((step, index) => (
        <li
          key={step.id}
          aria-current={index === currentIndex ? "step" : undefined}
          className="flex items-center gap-2"
        >
          <span
            className={cn(
              "flex size-[20px] shrink-0 items-center justify-center rounded-full font-data text-fine font-bold transition-[background-color,border-color,color] duration-150 ease-out-expo",
              index < currentIndex
                ? "bg-primary text-primary-foreground"
                : index === currentIndex
                  ? "border-2 border-primary text-foreground"
                  : "border border-control text-muted-foreground",
            )}
          >
            {index < currentIndex ? <Check className="size-[12px]" /> : index + 1}
          </span>
          <span
            className={cn(
              index === currentIndex
                ? "font-bold text-foreground"
                : "text-ink-2",
            )}
          >
            {step.label}
          </span>
          {index < steps.length - 1 ? (
            <span className="text-muted-foreground" aria-hidden>
              →
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
