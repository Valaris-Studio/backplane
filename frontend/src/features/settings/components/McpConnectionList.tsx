// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plug } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { useAuthModes } from "@/features/auth/api/use-auth-modes";
import {
  CARDS_WRITE,
  DECISIONS_REQUEST,
  NOTES_WRITE,
  OFFLINE_ACCESS,
  RESOLUTION_READ,
} from "@/features/mcp-connect/scopes";
import { joinNames } from "@/features/mcp-connect/workspace-access";
import type { McpConnection, McpConnectionStatus } from "@/types/mcp-connection";
import {
  connectionWorkspaces,
  useMcpConnections,
  useRevokeMcpConnection,
} from "../api/use-mcp-connections";
import { McpConnectionEditor } from "./McpConnectionEditor";

const STATUS_BADGE: Record<McpConnectionStatus, "success" | "info" | "warning" | "outline"> = {
  connected: "success",
  authorized: "info",
  expired: "warning",
  revoked: "outline",
};

// The website is the agent's own claim: linked only over https, never as
// javascript:, data: or plain http.
function httpsWebsite(uri: string | null): URL | null {
  if (!uri) return null;
  try {
    const url = new URL(uri);
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

export function McpConnectionList() {
  const { t } = useTranslation();
  const { data: modes } = useAuthModes();
  const { data: connections, isLoading, isError, isFetching, refetch } = useMcpConnections();

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[1, 2].map((placeholder) => (
          <div key={placeholder} className="h-24 animate-pulse rounded-[var(--radius-md)] bg-muted/50" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {isError ? (
        <div role="alert" className="space-y-2 rounded-[var(--radius-md)] border border-destructive/40 p-3 text-sm">
          <p>{t("settings.mcpConnections.loadFailed")}</p>
          <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
            {t("settings.mcpConnections.tryAgain")}
          </Button>
        </div>
      ) : null}

      {connections && connections.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-muted-foreground">
          <Plug className="h-8 w-8" aria-hidden />
          <p className="text-sm">{t("settings.mcpConnections.empty")}</p>
        </div>
      ) : null}

      {connections && connections.length > 0 ? (
        <>
          {modes?.remote_mcp_enabled === false ? (
            <p className="rounded-[var(--radius-md)] border border-border/60 bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
              {t("settings.mcpConnections.switchedOff")}
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">{t("settings.mcpConnections.unverified")}</p>
          <ul aria-label={t("a11y.settings.mcpConnections.list")} className="space-y-2">
            {connections.map((connection) => (
              <li key={connection.id}>
                <ConnectionCard connection={connection} />
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

type CardMode = "view" | "edit" | "confirmRevoke";
type FocusTarget = "heading" | "edit" | "revoke" | "cancelRevoke";

function ConnectionCard({ connection }: { connection: McpConnection }) {
  const { t } = useTranslation();
  const headingId = useId();
  const revoke = useRevokeMcpConnection();
  const [mode, setMode] = useState<CardMode>("view");
  const [justSaved, setJustSaved] = useState(false);
  const pendingFocus = useRef<FocusTarget | null>(null);
  const focusTargets = {
    heading: useRef<HTMLHeadingElement>(null),
    edit: useRef<HTMLButtonElement>(null),
    revoke: useRef<HTMLButtonElement>(null),
    cancelRevoke: useRef<HTMLButtonElement>(null),
  };

  // The control that had focus disappears when the card changes mode, so
  // focus is handed on explicitly once the new controls exist.
  useEffect(() => {
    const target = pendingFocus.current;
    pendingFocus.current = null;
    if (target) focusTargets[target].current?.focus();
  });

  const switchMode = (next: CardMode, focus: FocusTarget) => {
    pendingFocus.current = focus;
    setMode(next);
  };

  const agentName = connection.client.name ?? t("settings.mcpConnections.unnamedAgent");
  const website = httpsWebsite(connection.client.uri);
  const editable = connection.status === "authorized" || connection.status === "connected";
  const revocable = connection.status !== "revoked";

  const confirmRevoke = () => {
    revoke.mutate(connection.id, {
      onSuccess: () => switchMode("view", "heading"),
    });
  };

  return (
    <article
      aria-labelledby={headingId}
      className="space-y-3 rounded-[var(--radius-md)] border border-border/60 bg-[color:var(--color-surface-1)] px-4 py-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3
            id={headingId}
            ref={focusTargets.heading}
            tabIndex={-1}
            className="text-sm font-medium wrap-anywhere focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {agentName}
          </h3>
          {website ? (
            <a
              href={website.href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-primary underline-offset-4 wrap-anywhere hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {website.host}
            </a>
          ) : null}
        </div>
        <Badge variant={STATUS_BADGE[connection.status]} size="sm">
          {t(`settings.mcpConnections.status.${connection.status}`)}
        </Badge>
      </div>

      <ConnectionFacts connection={connection} />

      {connection.status === "expired" ? (
        <p className="text-xs text-muted-foreground">
          {t("settings.mcpConnections.expiredHint", { agent: agentName })}
        </p>
      ) : null}

      {justSaved && mode === "view" ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t("settings.mcpConnections.saved", { agent: agentName })}
        </p>
      ) : null}

      {mode === "edit" ? (
        <McpConnectionEditor
          connection={connection}
          agentName={agentName}
          onSaved={() => {
            setJustSaved(true);
            switchMode("view", "edit");
          }}
          onCancel={() => switchMode("view", "edit")}
        />
      ) : null}

      {mode === "confirmRevoke" ? (
        <div
          role="group"
          aria-label={t("a11y.settings.mcpConnections.revoke", { agent: agentName })}
          className="space-y-2 rounded-[var(--radius-md)] border border-destructive/40 p-3"
        >
          <p className="text-sm">{t("settings.mcpConnections.revokeConfirm", { agent: agentName })}</p>
          {revoke.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {t("settings.mcpConnections.revokeFailed")}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              ref={focusTargets.cancelRevoke}
              variant="ghost"
              size="sm"
              onClick={() => {
                revoke.reset();
                switchMode("view", "revoke");
              }}
            >
              {t("common.cancel")}
            </Button>
            <Button variant="destructive" size="sm" disabled={revoke.isPending} onClick={confirmRevoke}>
              {t("settings.mcpConnections.revoke")}
            </Button>
          </div>
        </div>
      ) : null}

      {mode === "view" && (editable || revocable) ? (
        <div className="flex flex-wrap justify-end gap-2">
          {editable ? (
            <Button
              ref={focusTargets.edit}
              variant="outline"
              size="sm"
              aria-label={t("a11y.settings.mcpConnections.edit", { agent: agentName })}
              onClick={() => {
                setJustSaved(false);
                setMode("edit");
              }}
            >
              {t("settings.mcpConnections.edit")}
            </Button>
          ) : null}
          {revocable ? (
            <Button
              ref={focusTargets.revoke}
              variant="ghost"
              size="sm"
              className="text-muted-foreground hover:text-destructive"
              aria-label={t("a11y.settings.mcpConnections.revoke", { agent: agentName })}
              onClick={() => {
                setJustSaved(false);
                switchMode("confirmRevoke", "cancelRevoke");
              }}
            >
              {t("settings.mcpConnections.revoke")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function ConnectionFacts({ connection }: { connection: McpConnection }) {
  const { t, i18n } = useTranslation();
  const workspaces = connectionWorkspaces(connection);
  const readOnlyNames = workspaces.filter(({ can_write }) => !can_write).map(({ name }) => name);
  const pausedIn = readOnlyNames.length > 0 ? joinNames(readOnlyNames, i18n.resolvedLanguage) : null;

  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-[minmax(0,auto)_minmax(0,1fr)]">
      <Fact label={t("settings.mcpConnections.workspaces")}>
        <ul className="space-y-1.5">
          {workspaces.map((workspace) => (
            <li key={workspace.id}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-medium wrap-anywhere">{workspace.name}</span>
                {workspace.can_write ? null : (
                  <Badge variant="outline" size="sm">
                    {t("settings.mcpConnections.readOnlyHere")}
                  </Badge>
                )}
              </div>
              {workspace.all_boards ? (
                <p className="text-muted-foreground">{t("settings.mcpConnections.allBoards")}</p>
              ) : (
                <ul>
                  {workspace.boards.map((board) => (
                    <li key={board.id} className="wrap-anywhere">
                      {board.name}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </Fact>
      <Fact label={t("settings.mcpConnections.permissions")}>
        <ul>
          <li>{t("settings.mcpConnections.readBoards")}</li>
          {connection.scopes.includes(RESOLUTION_READ) ? <li>{t("settings.mcpConnections.readResolution")}</li> : null}
          {connection.scopes.includes(DECISIONS_REQUEST) ? (
            <li>
              {t("settings.mcpConnections.requestDecisions")}
              {pausedIn ? (
                <span className="block text-muted-foreground">
                  {t("settings.mcpConnections.decisionsPaused", { workspaces: pausedIn })}
                </span>
              ) : null}
            </li>
          ) : null}
          {connection.scopes.includes(NOTES_WRITE) ? (
            <li>
              {t("settings.mcpConnections.leaveNotes")}
              {pausedIn ? (
                <span className="block text-muted-foreground">
                  {t("settings.mcpConnections.notesPaused", { workspaces: pausedIn })}
                </span>
              ) : null}
            </li>
          ) : null}
          {connection.scopes.includes(CARDS_WRITE) ? (
            <li>
              {t("settings.mcpConnections.changeCards")}
              {pausedIn ? (
                <span className="block text-muted-foreground">
                  {t("settings.mcpConnections.cardsPaused", { workspaces: pausedIn })}
                </span>
              ) : null}
            </li>
          ) : null}
          {connection.scopes.includes(OFFLINE_ACCESS) ? <li>{t("settings.mcpConnections.staysConnected")}</li> : null}
        </ul>
      </Fact>
      <Fact label={t("settings.mcpConnections.lastUsed")}>
        {connection.last_used_at ? formatDate(connection.last_used_at) : t("settings.mcpConnections.neverUsed")}
      </Fact>
      <Fact label={t("settings.mcpConnections.firstBoardRead")}>
        {connection.first_board_read_at
          ? formatDate(connection.first_board_read_at)
          : t("settings.mcpConnections.noBoardReadYet")}
      </Fact>
      {connection.revoked_at ? (
        <Fact label={t("settings.mcpConnections.revokedOn")}>{formatDate(connection.revoked_at)}</Fact>
      ) : null}
    </dl>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}
