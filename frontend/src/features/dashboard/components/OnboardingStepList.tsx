// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { StatusLabel, type LampKind } from "@/components/signal";
import { cn } from "@/lib/utils";
import { INLINE_LINK, TOUCH_TARGET } from "../utils/link-styles";

export type GuideStepState = "empty" | "done" | "skipped";

export interface GuideStep<Id extends string = string> {
  id: Id;
  label: string;
  hint: string;
  optionalLabel?: string;
  state: GuideStepState;
}

// Each state is a lamp and a word; the step to do next lights as waiting on the person.
const STATE_PRESENTATION: Record<GuideStepState, { lamp: LampKind; wordKey: string; actionKey: string }> = {
  done: { lamp: "done", wordKey: "onboarding.checklist.done", actionKey: "workspacePanel.setup.rowAction.view" },
  empty: { lamp: "idle", wordKey: "onboarding.checklist.pending", actionKey: "workspacePanel.setup.rowAction.start" },
  skipped: { lamp: "idle", wordKey: "onboarding.checklist.skipped", actionKey: "onboarding.checklist.revisit" },
};

interface OnboardingStepListProps<Id extends string> {
  steps: GuideStep<Id>[];
  activeStepId: Id | null;
  onOpen: (id: Id) => void;
}

// The guide as comp 01's rows: a ruled list, one row per step, its state in words and
// its one action, which opens the step's dialog with the mini form.
export function OnboardingStepList<Id extends string>({ steps, activeStepId, onOpen }: OnboardingStepListProps<Id>) {
  const { t } = useTranslation();
  return (
    <ol aria-label={t("onboarding.checklist.railAria")}>
      {steps.map((step) => (
        <StepRow
          key={step.id}
          step={step}
          active={step.id === activeStepId && step.state === "empty"}
          onOpen={onOpen}
        />
      ))}
    </ol>
  );
}

function StepRow<Id extends string>({
  step,
  active,
  onOpen,
}: {
  step: GuideStep<Id>;
  active: boolean;
  onOpen: (id: Id) => void;
}) {
  const { t } = useTranslation();
  const presentation = STATE_PRESENTATION[step.state];
  return (
    <li
      data-onboarding-step={step.id}
      data-step-state={step.state}
      className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-[14px] gap-y-[2px] border-b border-border py-[10px] sm:grid-cols-[112px_minmax(0,1fr)_auto] sm:items-baseline"
    >
      <span data-step-status className="col-start-1 row-start-1 text-small">
        <StatusLabel kind={active ? "waiting" : presentation.lamp}>{t(presentation.wordKey)}</StatusLabel>
      </span>
      <div className="col-start-1 row-start-2 min-w-0 sm:col-start-2 sm:row-start-1">
        <p className="text-row font-semibold text-foreground">
          {step.label}
          {step.optionalLabel && <span className="ml-[8px] text-small font-normal text-ink-2">{step.optionalLabel}</span>}
        </p>
        <p className="text-body text-ink-2">{step.hint}</p>
      </div>
      <button
        type="button"
        data-rail-step={step.id}
        aria-current={active ? "step" : undefined}
        onClick={() => onOpen(step.id)}
        className={cn(
          INLINE_LINK,
          TOUCH_TARGET,
          "col-start-2 row-span-2 self-center whitespace-nowrap text-body sm:col-start-3 sm:row-span-1 sm:self-baseline",
          active ? "font-semibold text-foreground" : "text-ink-2",
        )}
      >
        <span className="sr-only">{step.label}: </span>
        {t(presentation.actionKey)}
      </button>
    </li>
  );
}
