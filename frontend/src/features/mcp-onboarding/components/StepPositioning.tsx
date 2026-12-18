// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useDocsBasePath } from "@/pages/documentation/use-docs-base-path";

// The #1 confusion this wizard has to clear: people assume MCP access requires
// standing up a runner. It does not: they are two ways into the same board,
// and only the first one is on today's path.
export function StepPositioning({
  onNext,
  onBack,
}: {
  onNext: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const docsBasePath = useDocsBasePath();

  return (
    <div className="space-y-4" data-testid="wizard-step-positioning">
      <p className="text-body text-ink-2">{t("mcpOnboarding.positioningIntro")}</p>

      <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        <Pane
          title={t("mcpOnboarding.positioningMcpTitle")}
          body={t("mcpOnboarding.positioningMcpBody")}
          today
        />
        <Pane
          title={t("mcpOnboarding.positioningRunnersTitle")}
          body={t("mcpOnboarding.positioningRunnersBody")}
          note={t("onboarding.experimentalBadge")}
        />
      </div>

      <p className="text-body text-ink-2">{t("mcpOnboarding.positioningCoexistence")}</p>

      <p className="text-body font-semibold text-foreground">
        {t("mcpOnboarding.positioningNoRunnerNeeded")}
      </p>

      {/* One segment only: the docs router matches /documentation/:sectionSlug,
          so a DOC_GROUPS group id in the path resolves to nothing. */}
      <Link
        to={`${docsBasePath}/runners`}
        data-testid="wizard-runners-docs-link"
        className="inline-flex items-center gap-1.5 rounded-sm text-body font-medium text-foreground underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t("mcpOnboarding.positioningDocsLink")}
        <ArrowRight className="size-3.5" aria-hidden />
      </Link>

      <DialogFooter>
        <Button variant="outline" onClick={onBack} data-testid="wizard-back">
          {t("mcpOnboarding.back")}
        </Button>
        <Button onClick={onNext} data-testid="wizard-next">
          {t("mcpOnboarding.next")}
        </Button>
      </DialogFooter>
    </div>
  );
}

// The path for today is marked by a strong rule and weight, not by a tint.
function Pane({ title, body, note, today }: { title: string; body: string; note?: string; today?: boolean }) {
  return (
    <section className={cn("pt-2.5", today ? "border-t-2 border-rule-strong" : "border-t border-border")}>
      <h3 className="flex flex-wrap items-baseline gap-x-2 font-display text-lead leading-[21px] font-semibold text-foreground">
        {title}
        {note ? <span className="font-sans text-small font-medium text-muted-foreground">{note}</span> : null}
      </h3>
      <p className="mt-1.5 text-small text-ink-2">{body}</p>
    </section>
  );
}
