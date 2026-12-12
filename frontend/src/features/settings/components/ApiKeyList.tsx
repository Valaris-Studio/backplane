// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Key, Trash2 } from "lucide-react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { isReleaseVersion } from "@/features/mcp-onboarding/agent-handoff";
import { composeMcpUpdatePrompt } from "@/features/mcp-onboarding/mcp-update-handoff";
import { copyTextToClipboard } from "@/lib/clipboard";
import { formatDate } from "@/lib/format";
import type { ApiKey, McpUpdateNotice } from "@/types/api-key";
import { useApiKeys, useDeleteApiKey } from "../api/use-api-keys";

const COPIED_FEEDBACK_MS = 2000;

export function ApiKeyList() {
  const { t } = useTranslation();
  const { data: keys, isLoading } = useApiKeys();
  const deleteKey = useDeleteApiKey();
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const handleDelete = async (keyId: string) => {
    await deleteKey.mutateAsync(keyId);
    setConfirmId(null);
  };

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[1, 2].map((i) => (
          <div
            key={i}
            className="h-14 animate-pulse rounded-[var(--radius-md)] bg-muted/50"
          />
        ))}
      </div>
    );
  }

  if (!keys?.length) {
    return (
      <div className="flex flex-col items-center gap-2 py-8 text-muted-foreground">
        <Key className="h-8 w-8" />
        <p className="text-sm">{t("settings.noKeys")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {keys.map((key) => (
        <div
          key={key.id}
          data-testid="api-key-row"
          className="flex items-center justify-between gap-4 rounded-[var(--radius-md)] border border-border/60 bg-[color:var(--color-surface-1)] px-4 py-3"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{key.name}</p>
            <p className="text-xs text-muted-foreground">
              <RichTooltip i18nKey="settings.apiKeys.prefix" side="top">
                <code className="font-mono">{key.key_prefix}...</code>
              </RichTooltip>
              {" · "}
              {formatDate(key.created_at)}
              <McpServerVersion apiKey={key} />
            </p>
            {key.mcp_update ? (
              <McpUpdateAvailable apiKey={key} update={key.mcp_update} />
            ) : null}
          </div>
          <div className="shrink-0">
            {confirmId === key.id ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-destructive">
                  {t("settings.revokeConfirm")}
                </span>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => handleDelete(key.id)}
                  disabled={deleteKey.isPending}
                >
                  {t("settings.revokeKey")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmId(null)}
                >
                  {t("common.cancel")}
                </Button>
              </div>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setConfirmId(key.id)}
                className="text-muted-foreground hover:text-destructive"
                aria-label={t("a11y.settings.deleteApiKey")}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// Nothing at all until the key's MCP server has reported, so rows of keys
// used by scripts, runners or older servers render exactly as before.
function McpServerVersion({ apiKey }: { apiKey: ApiKey }) {
  const { t } = useTranslation();
  if (!apiKey.mcp_server_seen_at) return null;
  return (
    <>
      {" · "}
      <span>{mcpServerVersionLabel(apiKey.mcp_server_version, t)}</span>
    </>
  );
}

// No version: a server before 0.10.5, which cannot report one. A version that
// is not a release (`unknown` from a source checkout or an unreadable header)
// is not worth printing.
function mcpServerVersionLabel(version: string | null | undefined, t: TFunction): string {
  if (!version) return t("settings.apiKeyMcp.serverVersionUnreported");
  if (!isReleaseVersion(version)) return t("settings.apiKeyMcp.serverVersionUnknown");
  return t("settings.apiKeyMcp.serverVersion", { version });
}

function McpUpdateAvailable({
  apiKey,
  update,
}: {
  apiKey: ApiKey;
  update: McpUpdateNotice;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  // A refused copy already raises the clipboard helper's toast.
  const copyPrompt = async () => {
    const copiedSuccessfully = await copyTextToClipboard(
      composeMcpUpdatePrompt({
        keyName: apiKey.name,
        keyPrefix: apiKey.key_prefix,
        runningVersion: update.running_version,
        recommendedVersion: update.recommended_version,
      }),
    );
    setCopied(copiedSuccessfully);
    clearTimeout(copiedTimer.current);
    if (copiedSuccessfully) {
      copiedTimer.current = setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
    }
  };

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <Badge variant="warning" size="sm">
        {t("settings.apiKeyMcp.updateAvailable")}
      </Badge>
      <span className="text-xs text-muted-foreground">
        {t("settings.apiKeyMcp.recommends", { version: update.recommended_version })}
      </span>
      {/* The message pins the recommended version, so it is offered only
          for a version uvx can install. */}
      {isReleaseVersion(update.recommended_version) ? (
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={copyPrompt}
            aria-label={t("a11y.settings.copyMcpUpdateMessage", { key: apiKey.name })}
          >
            {copied ? (
              <Check className="text-success motion-safe:animate-pop-in" aria-hidden />
            ) : (
              <Copy aria-hidden />
            )}
            {t("settings.apiKeyMcp.copyMessage")}
          </Button>
          {/* Mounted before anything is copied: a live region that appears with
              its message is often not read out. */}
          <p role="status" className="sr-only">
            {copied ? t("settings.apiKeyMcp.messageCopied") : ""}
          </p>
        </>
      ) : null}
    </div>
  );
}
