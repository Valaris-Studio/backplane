// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, Plug } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { WizardSteps } from "@/components/ui/wizard-steps";
import { fadeInUp } from "@/lib/animations";
import { useMcpConnections } from "@/features/settings/api/use-mcp-connections";
import type { McpConnection } from "@/types/mcp-connection";
import { DEFAULT_REMOTE_AGENT, type RemoteAgent } from "./remote-agents";
import { StepRemoteConnect } from "./components/StepRemoteConnect";
import { StepRemoteVerify } from "./components/StepRemoteVerify";

type RemoteStep = "connect" | "verify";
const REMOTE_STEP_ORDER: RemoteStep[] = ["connect", "verify"];

interface Attempt {
  step: RemoteStep;
  ignoredConnectionIds: ReadonlySet<string>;
}

// Mirrors the local path: never persisted, derived from live connections on
// every open. A person with a live connection reopens on its current state;
// anyone else starts at connect, watching only for a connection made from now
// on. Ids, not timestamps, mark "from now on": the browser's clock and the
// server's need not agree.
function openingAttempt(connections: McpConnection[]): Attempt {
  const resumable = connections.find(({ status }) => status !== "revoked");
  return {
    step: resumable ? "verify" : "connect",
    ignoredConnectionIds: new Set(connections.map(({ id }) => id).filter((id) => id !== resumable?.id)),
  };
}

export function RemoteConnectionWizard({
  open,
  onOpenChange,
  remoteMcpUrl,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  remoteMcpUrl: string;
}) {
  const { t } = useTranslation();
  const connections = useMcpConnections({ enabled: open });
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [agent, setAgent] = useState<RemoteAgent>(DEFAULT_REMOTE_AGENT);
  const paneRef = useRef<HTMLDivElement>(null);

  // Gated on `attempt === null`, like the local path: it seeds the cursor
  // once, and a later refetch never yanks the person to another step.
  useEffect(() => {
    if (!open || attempt !== null || !connections.data) return;
    setAttempt(openingAttempt(connections.data));
  }, [open, attempt, connections.data]);

  // Deferred past the dialog's exit tween, as in the local path.
  useEffect(() => {
    if (open) return;
    const timer = setTimeout(() => {
      setAttempt(null);
      setAgent(DEFAULT_REMOTE_AGENT);
    }, 250);
    return () => clearTimeout(timer);
  }, [open]);

  const step = attempt?.step ?? null;
  useEffect(() => {
    if (!step || !paneRef.current) return;
    fadeInUp(paneRef.current, { offset: 8, duration: 0.22 });
  }, [step]);

  const goTo = (next: RemoteStep) => setAttempt((current) => (current ? { ...current, step: next } : current));
  const startAnotherAttempt = () =>
    setAttempt({
      step: "connect",
      ignoredConnectionIds: new Set((connections.data ?? []).map(({ id }) => id)),
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent role="dialog" aria-modal="true" className="max-w-2xl grid-cols-1">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Plug className="h-4 w-4 text-primary" />
            {t("mcpOnboarding.title")}
          </DialogTitle>
          <DialogDescription>{t("mcpOnboarding.subtitle")}</DialogDescription>
        </DialogHeader>

        {attempt === null ? (
          connections.isError ? (
            <div role="alert" className="space-y-2 rounded-[var(--radius-md)] border border-destructive/40 p-3 text-sm">
              <p>{t("mcpOnboarding.remote.verify.requestError")}</p>
              <Button
                variant="outline"
                size="sm"
                disabled={connections.isFetching}
                onClick={() => void connections.refetch()}
              >
                {t("mcpOnboarding.remote.verify.retry")}
              </Button>
            </div>
          ) : (
            <div data-testid="wizard-loading" className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              {t("mcpOnboarding.remote.loading")}
            </div>
          )
        ) : (
          <>
            <WizardSteps
              aria-label={t("a11y.mcpOnboarding.steps")}
              steps={REMOTE_STEP_ORDER.map((id) => ({
                id,
                label: t(id === "connect" ? "mcpOnboarding.stepConnect" : "mcpOnboarding.stepVerify"),
              }))}
              currentIndex={REMOTE_STEP_ORDER.indexOf(attempt.step)}
            />
            <div ref={paneRef} data-testid="wizard-pane">
              {attempt.step === "connect" ? (
                <StepRemoteConnect
                  remoteMcpUrl={remoteMcpUrl}
                  agent={agent}
                  onAgentChange={setAgent}
                  onNext={() => goTo("verify")}
                />
              ) : (
                <StepRemoteVerify
                  remoteMcpUrl={remoteMcpUrl}
                  ignoredConnectionIds={attempt.ignoredConnectionIds}
                  onBack={() => goTo("connect")}
                  onConnectAnother={startAnotherAttempt}
                  onDone={() => onOpenChange(false)}
                />
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
