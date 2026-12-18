// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { DISMISS_TOUCH_TARGET, INLINE_LINK, TOUCH_TARGET } from "@/features/dashboard/utils/link-styles";
import {
  mcpCalloutDismissedKey,
  readFlag,
  writeFlag,
} from "@/features/dashboard/utils/onboarding-storage";
import { remoteMcpUrlOf, useAuthModes } from "@/features/auth/api/use-auth-modes";
import { useApiKeys } from "@/features/settings/api/use-api-keys";
import { useMcpConnections } from "@/features/settings/api/use-mcp-connections";
import { cn } from "@/lib/utils";
import type { McpConnection } from "@/types/mcp-connection";

// "unknown" is a read that failed: nothing claims the agent is missing then.
export type AgentConnection = "loading" | "connected" | "not-connected" | "unknown";

/**
 * Whether this person has a coding agent connected over MCP. No stored flag:
 * it derives from live key data (any key with a last_used_at), which the
 * wizard's WS listener and polling refresh under `apiKeyKeys.all`, so it flips
 * the moment verification succeeds. With the remote MCP on, a remote
 * connection counts once it has read a board it was granted; the wizard's
 * verify step polls `mcpConnectionKeys.all`, so that flips live as well.
 */
function useAgentConnection(): { connection: AgentConnection; remote: boolean } {
  const modes = useAuthModes();
  const remote = remoteMcpUrlOf(modes.data) !== null;
  const keys = useApiKeys();
  const connections = useMcpConnections({ enabled: remote });

  if (modes.isPending) return { connection: "loading", remote };
  if (keys.data?.some((key) => key.last_used_at != null)) return { connection: "connected", remote };
  if (remote && connections.data?.some(hasReadABoard)) return { connection: "connected", remote };
  if (keys.isPending || (remote && connections.isPending)) return { connection: "loading", remote };
  if (!keys.data || (remote && !connections.data)) return { connection: "unknown", remote };
  return { connection: "not-connected", remote };
}

// Consenting or holding tokens is not enough: only a board read proves the
// agent works. A revoked connection no longer counts, whatever it once read.
function hasReadABoard(connection: McpConnection): boolean {
  return connection.status !== "revoked" && connection.first_board_read_at !== null;
}

// The dismissal is read by the callout and by the page that decides where the
// permanent entry goes, so both follow one stored flag through this event.
const CALLOUT_DISMISSED_EVENT = "valaris:connectAgentCallout:dismissed";

function subscribeToDismissal(onChange: () => void) {
  window.addEventListener(CALLOUT_DISMISSED_EVENT, onChange);
  return () => window.removeEventListener(CALLOUT_DISMISSED_EVENT, onChange);
}

export interface ConnectAgentPrompt {
  connection: AgentConnection;
  remote: boolean;
  // The callout is the entry: the agent is missing and the person has not closed it.
  calloutShowing: boolean;
  dismiss: () => void;
}

export function useConnectAgentPrompt(slug: string): ConnectAgentPrompt {
  const { connection, remote } = useAgentConnection();
  const dismissed = useSyncExternalStore(subscribeToDismissal, () => readFlag(mcpCalloutDismissedKey(slug)));
  return {
    connection,
    remote,
    calloutShowing: connection === "not-connected" && !dismissed,
    dismiss: () => {
      writeFlag(mcpCalloutDismissedKey(slug), true);
      window.dispatchEvent(new Event(CALLOUT_DISMISSED_EVENT));
    },
  };
}

/**
 * The activation prompt: connecting a coding agent over MCP is the step that
 * decides whether a new user keeps using Backplane, so while no agent is
 * connected this line is the panel's way in, until the person closes it
 * (persisted per workspace). After that the page head's quiet action is the
 * permanent entry. While anything is unknown (loading or errored) it renders
 * nothing: a transient 500 must not nag someone who connected months ago.
 */
export function ConnectAgentCallout({
  slug,
  onConnect,
}: {
  slug: string;
  onConnect: () => void;
}) {
  const { t } = useTranslation();
  const prompt = useConnectAgentPrompt(slug);
  const sentenceId = useId();

  if (!prompt.calloutShowing) return null;

  // One quiet line, like the setup line: what connecting does, the link in the
  // head's own words, and its dismissal. No filled button, no box. On a phone the line
  // is the link and its ×; the sentence shows from 768px and describes the link on
  // every width (a description may point at content that is not displayed).
  return (
    <p
      data-testid="connect-agent-callout"
      className="flex flex-wrap items-center gap-x-[10px] gap-y-[4px] text-[13.5px] leading-6 text-ink-2"
    >
      <span id={sentenceId} className="hidden md:inline">
        {t(prompt.remote ? "mcpOnboarding.remote.calloutHeadline" : "mcpOnboarding.calloutHeadline")}
      </span>
      <button
        type="button"
        onClick={onConnect}
        aria-describedby={sentenceId}
        data-testid="connect-agent-callout-cta"
        className={cn(INLINE_LINK, TOUCH_TARGET, "font-semibold text-foreground")}
      >
        {t("mcpOnboarding.launchTileTitle")}
      </button>
      <button
        type="button"
        onClick={prompt.dismiss}
        data-testid="connect-agent-callout-dismiss"
        aria-label={t("a11y.mcpOnboarding.dismissCallout")}
        className={cn(
          "inline-grid size-[28px] place-items-center rounded-sm text-muted-foreground transition-colors duration-150 ease-out hover:bg-surface-1 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          DISMISS_TOUCH_TARGET,
        )}
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </p>
  );
}
