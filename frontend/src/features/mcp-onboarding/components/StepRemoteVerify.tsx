// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Lamp, type LampKind } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { formatDate } from "@/lib/format";
import { Notice } from "@/features/auth/components/Notice";
import { joinNames } from "@/features/mcp-connect/workspace-access";
import { connectionWorkspaces, useMcpConnections } from "@/features/settings/api/use-mcp-connections";
import type { McpConnection, McpConnectionWorkspaceAccess } from "@/types/mcp-connection";
import { buildRemoteVerificationPrompt } from "../verification-prompt";
import { CopyableBlock } from "./CopyableBlock";

// Polling is the only signal (no websocket event for connections), and it
// runs only while the person is watching this step and something is still
// pending. Short, because they have just switched back from their agent.
export const REMOTE_VERIFY_POLL_MS = 5_000;

// The connection this step reports on: the newest one the wizard has not
// been told to ignore. The list arrives newest first.
function connectionUnderWatch(
  connections: McpConnection[] | undefined,
  ignoredConnectionIds: ReadonlySet<string>,
): McpConnection | undefined {
  return connections?.find(({ id }) => !ignoredConnectionIds.has(id));
}

// Verified means one thing: the connection has read a board it was granted.
function stillPending(connection: McpConnection | undefined): boolean {
  if (!connection) return true;
  if (connection.status === "authorized") return true;
  return connection.status === "connected" && connection.first_board_read_at === null;
}

type VerifyState = "waiting" | "authorized" | "connected" | "verified" | "expired" | "revoked";

// Waiting and expired need the person's next move; allowed and connected are
// the agent's turn, in progress; a revoked connection is simply over.
const STATE_LAMP: Record<VerifyState, LampKind> = {
  waiting: "waiting",
  authorized: "live",
  connected: "live",
  verified: "done",
  expired: "waiting",
  revoked: "idle",
};

function verifyStateOf(connection: McpConnection | undefined): VerifyState {
  if (!connection) return "waiting";
  if (connection.status === "connected" && connection.first_board_read_at !== null) return "verified";
  return connection.status;
}

export function StepRemoteVerify({
  remoteMcpUrl,
  ignoredConnectionIds,
  onBack,
  onConnectAnother,
  onDone,
}: {
  remoteMcpUrl: string;
  // Connections that existed before this attempt began: never mistaken for
  // the one the person is connecting now.
  ignoredConnectionIds: ReadonlySet<string>;
  onBack: () => void;
  onConnectAnother: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [hintsRequested, setHintsRequested] = useState(false);
  const { data, isError, isFetching, refetch } = useMcpConnections({
    refetchInterval: (query) =>
      query.state.status !== "error" &&
      stillPending(connectionUnderWatch(query.state.data, ignoredConnectionIds))
        ? REMOTE_VERIFY_POLL_MS
        : false,
  });

  const connection = connectionUnderWatch(data, ignoredConnectionIds);
  const state = verifyStateOf(connection);
  const agentName = connection?.client.name ?? t("mcpOnboarding.remote.unnamedAgent");

  return (
    <div className="space-y-5" data-testid="wizard-step-remote-verify">
      {isError ? (
        <div className="space-y-3">
          <Notice>{t("mcpOnboarding.remote.verify.requestError")}</Notice>
          <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
            {t("mcpOnboarding.remote.verify.retry")}
          </Button>
        </div>
      ) : (
        <div role="status" aria-live="polite" className="border-y border-border py-3">
          <StatePanel state={state} connection={connection} agentName={agentName} />
        </div>
      )}

      {!isError && state === "waiting" ? (
        hintsRequested ? (
          <NothingArrivedHints remoteMcpUrl={remoteMcpUrl} checking={isFetching} onCheckAgain={() => void refetch()} />
        ) : (
          <Button
            variant="outline"
            onClick={() => {
              setHintsRequested(true);
              void refetch();
            }}
          >
            {t("mcpOnboarding.remote.verify.didThis")}
          </Button>
        )
      ) : null}

      {!isError && state === "connected" ? (
        <CopyableBlock
          label={t("mcpOnboarding.remote.verify.checkLabel")}
          value={buildRemoteVerificationPrompt()}
          copyLabel={t("a11y.mcpOnboarding.remote.copyCheck")}
          testid="wizard-remote-check-prompt"
        />
      ) : null}

      <DialogFooter>
        <Button variant="outline" onClick={onBack} data-testid="wizard-back">
          {t("mcpOnboarding.back")}
        </Button>
        {connection ? (
          <Button variant="outline" onClick={onConnectAnother} data-testid="wizard-connect-another">
            {t("mcpOnboarding.verifyConnectAnother")}
          </Button>
        ) : null}
        <Button onClick={onDone} data-testid="wizard-done">
          {t("mcpOnboarding.close")}
        </Button>
      </DialogFooter>
    </div>
  );
}

function StatePanel({
  state,
  connection,
  agentName,
}: {
  state: VerifyState;
  connection: McpConnection | undefined;
  agentName: string;
}) {
  const { t, i18n } = useTranslation();
  const copy = (key: string, values?: Record<string, string>) => t(`mcpOnboarding.remote.verify.${key}`, values);

  switch (state) {
    case "waiting":
      return (
        <Panel testid="wizard-remote-verify-waiting" state={state}
          title={copy("waitingTitle")} body={copy("waitingBody")} />
      );
    case "authorized":
      return (
        <Panel testid="wizard-remote-verify-authorized" state={state}
          title={copy("authorizedTitle", { agent: agentName })} body={copy("authorizedBody", { agent: agentName })} />
      );
    case "connected":
      return (
        <Panel testid="wizard-remote-verify-connected" state={state}
          title={copy("connectedTitle", { agent: agentName })} body={copy("connectedBody")} />
      );
    case "verified": {
      const firstBoardReadAt = connection?.first_board_read_at;
      if (!connection || !firstBoardReadAt) return null;
      const workspaces = connectionWorkspaces(connection);
      return (
        <Panel testid="wizard-remote-verify-verified" state={state}
          title={copy("verifiedTitle")}
          body={copy("verifiedBody", {
            agent: agentName,
            // The read may have been in any of them: "in Acme or Beta".
            workspace: joinNames(workspaces.map(({ name }) => name), i18n.resolvedLanguage, "disjunction"),
            date: formatDate(firstBoardReadAt),
          })}
        >
          {workspaces.length === 1 ? (
            <ReachedBoards workspace={workspaces[0]!} />
          ) : (
            <ul role="list" className="space-y-1.5 text-body text-foreground">
              {workspaces.map((workspace) => (
                <li key={workspace.id}>
                  <span className="font-semibold wrap-anywhere">{workspace.name}</span>
                  <ReachedBoards workspace={workspace} />
                </li>
              ))}
            </ul>
          )}
          <p className="text-small text-muted-foreground">{copy("verifiedChange")}</p>
        </Panel>
      );
    }
    case "expired":
      return (
        <Panel testid="wizard-remote-verify-expired" state={state}
          title={copy("expiredTitle")} body={copy("expiredBody", { agent: agentName })} />
      );
    case "revoked":
      return (
        <Panel testid="wizard-remote-verify-revoked" state={state}
          title={copy("revokedTitle")} body={copy("revokedBody", { agent: agentName })} />
      );
  }
}

function ReachedBoards({ workspace }: { workspace: McpConnectionWorkspaceAccess }) {
  const { t } = useTranslation();
  if (workspace.all_boards) {
    return <p className="text-body text-foreground">{t("settings.mcpConnections.allBoards")}</p>;
  }
  return (
    <ul className="list-disc pl-5 text-body text-foreground marker:text-muted-foreground">
      {workspace.boards.map((board) => (
        <li key={board.id} className="wrap-anywhere">
          {board.name}
        </li>
      ))}
    </ul>
  );
}

function Panel({
  testid,
  state,
  title,
  body,
  children,
}: {
  testid: string;
  state: VerifyState;
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  return (
    <div data-testid={testid} className="min-w-0 space-y-1.5">
      <p className="flex items-center gap-2 text-body font-semibold text-foreground wrap-anywhere">
        <Lamp kind={STATE_LAMP[state]} />
        {title}
      </p>
      <p className="text-body text-ink-2 wrap-anywhere">{body}</p>
      {children}
    </div>
  );
}

function NothingArrivedHints({
  remoteMcpUrl,
  checking,
  onCheckAgain,
}: {
  remoteMcpUrl: string;
  checking: boolean;
  onCheckAgain: () => void;
}) {
  const { t } = useTranslation();
  const titleRef = useRef<HTMLParagraphElement>(null);

  // Replaces the button that asked for it, so focus moves here with it.
  useEffect(() => titleRef.current?.focus(), []);

  return (
    <div data-testid="wizard-remote-verify-hints" className="border-b border-border pb-3">
      <p
        ref={titleRef}
        tabIndex={-1}
        className="rounded-sm text-body font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t("mcpOnboarding.remote.verify.hintsTitle")}
      </p>
      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-small text-ink-2 marker:text-muted-foreground">
        <li className="wrap-anywhere">{t("mcpOnboarding.remote.verify.hintUrl", { url: remoteMcpUrl })}</li>
        <li>{t("mcpOnboarding.remote.verify.hintSignIn")}</li>
        <li>{t("mcpOnboarding.remote.verify.hintAllow")}</li>
        <li>{t("mcpOnboarding.remote.verify.hintClaudeTeam")}</li>
      </ul>
      <div className="mt-3 flex justify-end">
        <Button variant="outline" size="sm" disabled={checking} onClick={onCheckAgain}>
          {t("mcpOnboarding.remote.verify.checkAgain")}
        </Button>
      </div>
    </div>
  );
}
