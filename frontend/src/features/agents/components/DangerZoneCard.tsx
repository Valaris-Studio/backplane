// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Check, Copy, Download, KeyRound } from "lucide-react";
import { SectionHeading, StatusLabel } from "@/components/signal";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { copyTextToClipboard } from "@/lib/clipboard";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import { useRotateAgentKey } from "../hooks/useAgentMetrics";
import { downloadAgentConfigBundle } from "../utils/exportConfig";
import type { AgentCreated } from "../api/agents";

interface DangerZoneCardProps {
  slug: string;
  agentId: string;
  agentName: string;
  lastKeyRotatedAt: string | null;
}

type DialogPhase = "confirm" | "success";

export function DangerZoneCard({
  slug,
  agentId,
  agentName,
  lastKeyRotatedAt,
}: DangerZoneCardProps) {
  const { t } = useTranslation();
  const rotate = useRotateAgentKey(slug);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<DialogPhase>("confirm");
  const [rotated, setRotated] = useState<AgentCreated | null>(null);
  const [copied, setCopied] = useState(false);

  const resetDialog = () => {
    setOpen(false);
    setPhase("confirm");
    setRotated(null);
    setCopied(false);
  };

  const handleConfirm = () => {
    rotate.mutate(agentId, {
      onSuccess: (agent) => {
        setRotated(agent);
        setPhase("success");
        toast.success(t("agents.rotateApiKeySuccess"));
      },
      onError: () => toast.error(t("common.loadError")),
    });
  };

  const handleCopy = async () => {
    if (!rotated?.raw_api_key) return;
    const copiedSuccessfully = await copyTextToClipboard(rotated.raw_api_key);
    if (!copiedSuccessfully) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadBundle = async () => {
    try {
      await downloadAgentConfigBundle(agentId, agentName);
    } catch {
      toast.error(t("agents.configSaveError"));
    }
  };

  const rotatedLabel = lastKeyRotatedAt ? (
    <time dateTime={lastKeyRotatedAt} title={formatExactDateTime(lastKeyRotatedAt, { seconds: true })}>
      <span>{t("agents.lastRotatedAt", { when: formatWhen(lastKeyRotatedAt) })}</span>
      <span className="sr-only"> {formatExactDateTime(lastKeyRotatedAt, { seconds: true })}</span>
    </time>
  ) : (
    t("agents.neverRotated")
  );

  return (
    <section aria-labelledby={`runner-danger-${agentId}`} className="space-y-4">
      <SectionHeading
        as="h3"
        id={`runner-danger-${agentId}`}
        title={<StatusLabel kind="failure">{t("agents.dangerZone")}</StatusLabel>}
      />
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <p className="text-body font-semibold text-foreground">
              {t("agents.rotateApiKey")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("agents.rotateApiKeyDescription")}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {rotatedLabel}
            </p>
          </div>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => setOpen(true)}
            className="sm:shrink-0"
          >
            <KeyRound className="mr-1.5 h-3.5 w-3.5" />
            {t("agents.rotateApiKey")}
          </Button>
        </div>
      </div>

      <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : resetDialog())}>
        <DialogContent>
          {phase === "confirm" ? (
            <>
              <DialogHeader>
                <DialogTitle>{t("agents.rotateApiKey")}</DialogTitle>
                <DialogDescription>
                  {t("agents.rotateApiKeyConfirm")}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={resetDialog}>
                  {t("common.cancel")}
                </Button>
                <Button
                  variant="destructive"
                  onClick={handleConfirm}
                  disabled={rotate.isPending}
                >
                  {rotate.isPending ? t("common.saving") : t("agents.rotateApiKey")}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>{t("agents.rotateApiKey")}</DialogTitle>
                <DialogDescription>
                  {t("agents.apiKeyWarning")}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-fine font-semibold text-foreground">
                    {t("agents.apiKey")}
                  </label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 overflow-x-auto rounded-sm border border-control bg-surface-1 px-3 py-2 font-mono text-xs text-foreground">
                      {rotated?.raw_api_key}
                    </code>
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={handleCopy}
                      className="size-[36px] flex-shrink-0"
                      aria-label={t("a11y.agents.copyToken")}
                    >
                      {copied ? (
                        <Check className="h-3.5 w-3.5 text-live" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadBundle}
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  {t("agents.downloadNewBundle")}
                </Button>
              </div>

              <DialogFooter>
                <Button onClick={resetDialog}>{t("common.done")}</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
