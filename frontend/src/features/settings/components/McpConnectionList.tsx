// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { EmptyState } from "@/components/layout/EmptyState";
import { Lamp, StatusLabel, type LampKind } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { formatExactDateTime, formatShortDate, formatWhen } from "@/lib/format";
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

// An expired connection waits on the person to sign in again or revoke it; the others need nothing.
const STATUS_LAMP: Record<McpConnectionStatus, LampKind> = {
  connected: "done",
  authorized: "idle",
  expired: "waiting",
  revoked: "idle",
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
      <SkeletonRegion label={t("settings.mcpConnections.loading")} className="border-t border-border">
        {[1, 2].map((placeholder) => (
          <div key={placeholder} className="space-y-2 border-b border-border py-3.5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-56" />
          </div>
        ))}
      </SkeletonRegion>
    );
  }

  return (
    <div className="space-y-3">
      {isError ? (
        <EmptyState
          variant="error"
          headingLevel={3}
          title={t("settings.mcpConnections.loadFailedTitle")}
          description={t("settings.mcpConnections.loadFailed")}
          onRetry={() => void refetch()}
          retrying={isFetching}
          className="py-4"
        />
      ) : null}

      {connections && connections.length === 0 ? (
        <EmptyState
          headingLevel={3}
          title={t("settings.mcpConnections.empty")}
          description={t("settings.mcpConnections.emptyHint")}
          className="py-4"
        />
      ) : null}

      {connections && connections.length > 0 ? (
        <>
          {modes?.remote_mcp_enabled === false ? (
            <p className="flex items-start gap-2.5 text-body text-ink-2">
              <Lamp kind="waiting" className="mt-[0.3em]" />
              <span>{t("settings.mcpConnections.switchedOff")}</span>
            </p>
          ) : null}
          <p className="text-small text-muted-foreground">{t("settings.mcpConnections.unverified")}</p>
          <ul role="list" aria-label={t("a11y.settings.mcpConnections.list")} className="border-t border-border">
            {connections.map((connection) => (
              <li key={connection.id} className="border-b border-border">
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
      className="space-y-3 py-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3
            id={headingId}
            ref={focusTargets.heading}
            tabIndex={-1}
            className="text-row font-semibold wrap-anywhere focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {agentName}
          </h3>
          {website ? (
            <a
              href={website.href}
              target="_blank"
              rel="noopener noreferrer"
              className="font-data text-figure text-ink-2 underline decoration-control underline-offset-4 wrap-anywhere hover:text-foreground focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {website.host}
            </a>
          ) : null}
        </div>
        <StatusLabel kind={STATUS_LAMP[connection.status]} className="text-small">
          {t(`settings.mcpConnections.status.${connection.status}`)}
        </StatusLabel>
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
          className="space-y-2 border-l border-control pl-4"
        >
          <p className="text-body">{t("settings.mcpConnections.revokeConfirm", { agent: agentName })}</p>
          {revoke.isError ? (
            <p role="alert" className="text-body text-failure">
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
    <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-small sm:grid-cols-[minmax(0,auto)_minmax(0,1fr)]">
      <Fact label={t("settings.mcpConnections.workspaces")}>
        <ul className="space-y-1.5">
          {workspaces.map((workspace) => (
            <li key={workspace.id}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-medium wrap-anywhere">{workspace.name}</span>
                {workspace.can_write ? null : (
                  <span className="text-muted-foreground">{t("settings.mcpConnections.readOnlyHere")}</span>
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
        {connection.last_used_at ? (
          <When at={connection.last_used_at} format={formatWhen} />
        ) : (
          t("settings.mcpConnections.neverUsed")
        )}
      </Fact>
      <Fact label={t("settings.mcpConnections.firstBoardRead")}>
        {connection.first_board_read_at ? (
          <When at={connection.first_board_read_at} format={formatWhen} />
        ) : (
          t("settings.mcpConnections.noBoardReadYet")
        )}
      </Fact>
      {connection.revoked_at ? (
        <Fact label={t("settings.mcpConnections.revokedOn")}>
          <When at={connection.revoked_at} format={formatShortDate} />
        </Fact>
      ) : null}
    </dl>
  );
}

// The words say when; the exact moment stays on hover and for screen readers.
function When({ at, format }: { at: string; format: (value: string) => string }) {
  const exact = formatExactDateTime(at);
  return (
    <time dateTime={at} title={exact}>
      {format(at)}
      <span className="sr-only"> ({exact})</span>
    </time>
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
