// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { ExternalLink } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { StatusLabel } from "@/components/signal";
import type { LifecycleStep } from "../../api/pipelineConfig";

// Resolved prompt entry for a single lifecycle LLM step. Computed at the page
// level from the workspace prompt_configs + prompt_defaults queries (override
// beats default) and threaded down through LifecycleRoleCard ->
// SortableLifecycleStep -> this row. `role` and `stageToken` are carried
// explicitly because the slug shape `${role}-${stage}` is not reversibly
// splittable when either half contains a hyphen.
export interface ResolvedLifecycleStepPrompt {
  stepName: string;
  stageToken: string;
  role: string;
  slug: string;
  contentPreview: string;
  workspaceSlug: string;
  isCustom: boolean;
  isMissing: boolean;
}

interface LifecycleLLMStepPromptProps {
  step: LifecycleStep;
  resolved: ResolvedLifecycleStepPrompt | undefined;
  role: string;
  workspaceSlug: string;
}

export function LifecycleLLMStepPrompt({
  step,
  resolved,
  role,
  workspaceSlug,
}: LifecycleLLMStepPromptProps) {
  const { t } = useTranslation();

  // The row only makes sense for LLM steps with a stage token. Non-LLM kinds
  // never mount this; an LLM step with no stage yet renders nothing so the
  // operator can complete the form before a prompt link is offered.
  if (step.kind !== "llm") return null;
  const stageToken = step.params?.stage;
  if (!stageToken) return null;

  // Both links target the standalone prompts page directly (never the legacy
  // /agents/prompts redirect). Param shape carries the intent: role+stage opens
  // the create-new-stage dialog prefilled (author a missing prompt); role-only
  // filters the page to the role's existing prompts (edit/customize).
  const authorHref = `/${workspaceSlug}/runner/prompts?role=${encodeURIComponent(
    role,
  )}&stage=${encodeURIComponent(stageToken)}`;
  const editHref = `/${workspaceSlug}/runner/prompts?role=${encodeURIComponent(role)}`;

  if (!resolved) {
    return (
      <div
        data-testid="lifecycle-llm-step-prompt-missing"
        className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[4px] text-small"
      >
        <StatusLabel kind="waiting" className="min-w-0">
          {t("pipeline.lifecycle.step.llm.promptMissing", { stage: stageToken })}
        </StatusLabel>
        <Link
          to={authorHref}
          aria-label={t("pipeline.lifecycle.step.llm.authorPromptAriaLabel", {
            stage: stageToken,
          })}
          className={PROMPT_LINK}
        >
          <ExternalLink className="size-[14px]" aria-hidden />
          {t("pipeline.lifecycle.step.llm.authorPrompt")}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[4px]">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-[8px] gap-y-[2px] text-small">
        <span className="text-fine font-semibold text-ink-2">
          {t("pipeline.lifecycle.step.llm.resolvedPrompt")}
        </span>
        <code
          data-testid="lifecycle-llm-step-prompt-slug"
          className="font-mono text-small text-foreground [overflow-wrap:anywhere]"
        >
          {resolved.slug}
        </code>
        <Badge variant={resolved.isCustom ? "default" : "secondary"} size="sm">
          {resolved.isCustom ? t("prompts.custom") : t("prompts.default")}
        </Badge>
      </div>
      <Link
        to={editHref}
        aria-label={t("pipeline.lifecycle.step.llm.promptLinkAriaLabel", {
          slug: resolved.slug,
        })}
        className={PROMPT_LINK}
      >
        <ExternalLink className="size-[14px]" aria-hidden />
        {t("pipeline.lifecycle.step.llm.editPrompt")}
      </Link>
    </div>
  );
}

const PROMPT_LINK =
  "inline-flex min-h-[30px] items-center gap-[6px] rounded-[var(--radius-cap)] text-small font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px]";
