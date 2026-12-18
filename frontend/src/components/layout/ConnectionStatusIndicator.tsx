// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Lamp, StatusLabel, type LampKind } from "@/components/signal";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { useWebSocket } from "@/hooks/use-websocket";
import { cn } from "@/lib/utils";
import { shellUtilityClass } from "./shell-utility";

type VisualState = "connected" | "connecting" | "disconnected";

function toVisualState(status: string): VisualState {
  if (status === "connected") return "connected";
  if (status === "disconnected") return "disconnected";
  return "connecting";
}

const LAMP_FOR_STATE: Record<VisualState, LampKind> = {
  connected: "live",
  connecting: "idle",
  disconnected: "failure",
};

// `compact`: the lamp alone, for a bar short of room; the name and the
// tooltip still say the state in words.
export function ConnectionStatusIndicator({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const { status } = useWebSocket();
  const visual = toVisualState(status);
  const word = t(`shell.connection.${visual}`);

  // A state, not an action: plain content, so the tooltip's wrapper is its one
  // Tab stop (no button role) and Enter or a click opens the details. The
  // visible word leads what is read, then the full status.
  const fullStatus = t(`ui.connection.status.${visual}`);
  return (
    <RichTooltip i18nKey={`chrome.connectionStatus.${visual}`} side="bottom">
      <span className={cn(shellUtilityClass, compact && "w-[34px] justify-center px-0")}>
        <span data-testid="connection-status" data-status={visual} className="inline-flex">
          {compact ? (
            <Lamp kind={LAMP_FOR_STATE[visual]} className="text-small" />
          ) : (
            <StatusLabel kind={LAMP_FOR_STATE[visual]} className="text-small">
              {word}
            </StatusLabel>
          )}
        </span>
        <span className="sr-only">{compact ? `${word}, ${fullStatus}` : `, ${fullStatus}`}</span>
      </span>
    </RichTooltip>
  );
}
