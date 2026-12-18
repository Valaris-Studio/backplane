// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useReaderValue } from "../hooks/use-find-navigation";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Check,
  Copy,
  FilePen,
  FileText,
  GitFork,
  Globe,
  Plug,
  Search,
  SquareTerminal,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Lamp } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import type { LinkProvenance, SessionCallItem, WithheldField } from "@/types/agent-session";
import { useSessionReaderActive } from "../api/use-session-contents";
import { useSessionCall } from "../api/use-sessions";
import { callError, callOutput, formatCallDuration, OUTPUT_DISPLAY_LIMIT } from "../utils/call-content";
import { usePromptsHidden } from "../hooks/use-hide-prompts";
import { formatBytes, formatClock } from "../utils/format";
import { presentArgs } from "../utils/presenter";
import { CallContentText } from "./PromptText";
import { SessionCallContent } from "./SessionCallContent";
import { LinePlaceholders } from "./SessionStates";
import { WithheldChip } from "./WithheldChip";
import { WorkChip } from "./WorkChip";

type KindTone = "tool" | "file" | "work" | "error";

// Call kinds are not states: they read by icon and ink weight. Only a failed call is lit.
const TONE_COLOR: Record<KindTone, string> = {
  tool: "var(--color-ink-2)",
  file: "var(--color-ink-2)",
  work: "var(--color-foreground)",
  error: "var(--color-failure)",
};

const TOOL_ICONS: [RegExp, LucideIcon, KindTone][] = [
  [/^(edit|write|multi_?edit|apply_?patch|notebook_?edit|str_replace)/i, FilePen, "file"],
  [/^(bash|shell|exec|command|run)/i, SquareTerminal, "tool"],
  [/^(read|view|cat)/i, FileText, "tool"],
  [/^(grep|glob|ls|list|search|find|rg)/i, Search, "tool"],
  [/^(task|agent|spawn)/i, GitFork, "tool"],
  [/^web/i, Globe, "tool"],
];

function callVisual(item: SessionCallItem): { Icon: LucideIcon; tone: KindTone } {
  if (item.outcome === "failed") {
    const match = TOOL_ICONS.find(([pattern]) => pattern.test(item.name ?? ""));
    return { Icon: item.kind === "mcp" ? Plug : (match?.[1] ?? Wrench), tone: "error" };
  }
  if (item.kind === "mcp") return { Icon: Plug, tone: item.work_refs.length ? "work" : "tool" };
  const match = TOOL_ICONS.find(([pattern]) => pattern.test(item.name ?? ""));
  return match ? { Icon: match[1], tone: match[2] } : { Icon: Wrench, tone: "tool" };
}

export function callDisplayName(item: SessionCallItem): string {
  if (item.kind === "mcp" && item.mcp_server && item.mcp_tool) return `${item.mcp_server} · ${item.mcp_tool}`;
  return item.name ?? item.mcp_tool ?? "";
}

function withheldBytes(item: SessionCallItem, field: WithheldField): number | null | undefined {
  const entry = item.withheld.find((withheld) => withheld.field === field);
  return entry ? entry.bytes : undefined;
}

const ARGS_CLASSES = "min-w-0 truncate font-mono text-xs text-muted-foreground";

function CallArguments({ toolName, args }: { toolName: string | null; args: string }) {
  const promptsHidden = usePromptsHidden();
  if (!promptsHidden) return <span className={ARGS_CLASSES}>{args}</span>;
  const { visible, hidden } = presentArgs(toolName, args);
  return (
    <span className={cn(ARGS_CLASSES, "inline-flex gap-[0.5ch]")}>
      {visible ? <span className="shrink-0">{visible}</span> : null}
      {hidden ? <CallContentText text={hidden} className="min-w-0 truncate" /> : null}
    </span>
  );
}

export function KindIcon({ Icon, tone }: { Icon: LucideIcon; tone: KindTone }) {
  return (
    <span
      aria-hidden
      className="grid size-[1.6rem] shrink-0 place-items-center rounded-[var(--radius-cap)]"
      style={{ color: TONE_COLOR[tone], backgroundColor: `color-mix(in oklab, ${TONE_COLOR[tone]} 12%, transparent)` }}
    >
      <Icon className="size-[0.9rem]" />
    </span>
  );
}

interface CallRowProps {
  slug: string;
  sessionId: string;
  item: SessionCallItem;
  evidenceProvenance?: LinkProvenance;
}

export function CallRow({ slug, sessionId, item, evidenceProvenance }: CallRowProps) {
  const { t } = useTranslation();
  const failed = item.outcome === "failed";
  const [expanded, setExpanded] = useReaderValue(`call:${item.key}`, failed && !evidenceProvenance);
  const panelId = useId();
  const { Icon, tone } = callVisual(item);
  const name = callDisplayName(item);
  const argumentsWithheld = withheldBytes(item, "arguments");
  const outputWithheld = withheldBytes(item, "output");

  return (
    <li data-call-row="" data-call-key={item.key} id={`session-call-${item.key}`} tabIndex={-1}>
      {evidenceProvenance ? <div className="mb-1.5 grid gap-0.5 text-[13px] text-ink-2">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <time dateTime={item.started_at} className="tabular-nums">{formatClock(item.started_at)}</time>
          <span className="font-semibold">{t(`sessions.evidence.${evidenceProvenance}`)}</span>
        </p>
        <p>{t(`sessions.evidence.${evidenceProvenance}Hint`)}</p>
      </div> : null}
      <div
        className={cn(
          "-mx-2 grid grid-cols-[1.6rem_minmax(0,1fr)_auto] items-center gap-x-2.5 rounded-[var(--radius-cap)] px-2 py-1 text-small transition-colors duration-150 ease-out hover:bg-surface-1",
        )}
      >
        <KindIcon Icon={Icon} tone={tone} />
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={expanded ? panelId : undefined}
            onClick={() => setExpanded((open) => !open)}
            className="flex min-w-0 max-w-full items-center gap-2 rounded-[var(--radius-cap)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span data-call-name="" className="shrink-0 whitespace-nowrap font-bold text-foreground">
              {name}
            </span>
            {item.args_preview ? <CallArguments toolName={item.name} args={item.args_preview} /> : null}
          </button>
          {!item.args_preview && argumentsWithheld !== undefined ? (
            <WithheldChip
              label={
                argumentsWithheld === null
                  ? t("sessions.timeline.argsWithheld")
                  : t("sessions.timeline.argsWithheldSize", { size: formatBytes(argumentsWithheld) })
              }
            />
          ) : null}
          {item.work_refs.map((ref) => (
            <WorkChip key={`${ref.workspace_id}-${ref.entity_type}-${ref.entity_id}-${ref.relation}`} slug={slug} work={ref} className="shrink" />
          ))}
        </div>
        <div className="flex items-center gap-3 whitespace-nowrap text-[13px] text-ink-2">
          {/* Expanded, the panel states the output once; the row stays quiet. */}
          {expanded ? null : item.output === "withheld" ? (
            <WithheldChip
              label={
                outputWithheld != null
                  ? t("sessions.timeline.outputWithheldSize", { size: formatBytes(outputWithheld) })
                  : t("sessions.timeline.outputWithheld")
              }
              accessibleLabel={
                outputWithheld != null
                  ? t("sessions.timeline.outputWithheldLabelSize", { size: formatBytes(outputWithheld) })
                  : t("sessions.timeline.outputWithheldLabel")
              }
              className="max-md:hidden"
            />
          ) : null}
          {item.duration_ms !== null ? <span className="font-data text-xs">{formatCallDuration(item.duration_ms)}</span> : null}
          <CallOutcome item={item} />
        </div>
      </div>
      {expanded ? <CallDetailPanel key={JSON.stringify([slug, sessionId, item.key, item.call_id])} id={panelId} slug={slug} sessionId={sessionId} item={item} /> : null}
    </li>
  );
}

function CallOutcome({ item }: { item: SessionCallItem }) {
  const { t } = useTranslation();
  switch (item.outcome) {
    case "succeeded":
      return (
        <Check
          role="img"
          aria-label={t("sessions.timeline.outcome.succeeded")}
          className="size-3.5 text-ink-2"
        />
      );
    case "failed":
      return (
        <span className="inline-flex items-center gap-1.5 font-semibold text-failure">
          <Lamp kind="failure" />
          {item.exit_code !== null
            ? t("sessions.timeline.outcome.exit", { code: item.exit_code })
            : t("sessions.timeline.outcome.failed")}
        </span>
      );
    case "running":
      return <span className="font-medium">{t("sessions.timeline.outcome.running")}</span>;
    case "unknown":
      return <span className="font-medium italic">{t("sessions.timeline.outcome.unknown")}</span>;
    default:
      return null;
  }
}

interface CallDetailPanelProps {
  id: string;
  slug: string;
  sessionId: string;
  item: SessionCallItem;
}

function CallDetailPanel({ id, slug, sessionId, item }: CallDetailPanelProps) {
  const { t } = useTranslation();
  const active = useSessionReaderActive();
  const detail = useSessionCall(slug, sessionId, item.key, active);
  const promptsHidden = usePromptsHidden();
  const [copied, setCopied] = useState(false);
  const events = detail.data?.events ?? [];
  const error = callError(events);
  const output = item.output === "sent" ? callOutput(events) : null;
  const shownOutput = output && output.length > OUTPUT_DISPLAY_LIMIT ? output.slice(0, OUTPUT_DISPLAY_LIMIT) : output;
  const outputWithheld = withheldBytes(item, "output");

  return (
    <div
      id={id}
      className="mt-1 mb-2 ml-[2.1rem] grid gap-2 border-l border-control py-1 pl-3.5 text-[13.5px]"
    >
      {detail.isPending ? (
        <LinePlaceholders label={t("sessions.timeline.detail.loading")} />
      ) : detail.isError ? (
        <p className="text-failure">{t("sessions.timeline.detail.loadError")}</p>
      ) : null}
      <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
        {error ? (
          <>
            <dt className="text-xs font-semibold text-ink-2">{t("sessions.timeline.detail.error")}</dt>
            <dd className="whitespace-pre-wrap break-words font-mono text-[13px] text-failure">
              <CallContentText text={error} />
            </dd>
          </>
        ) : null}
        <dt className="text-xs font-semibold text-ink-2">{t("sessions.timeline.detail.output")}</dt>
        <dd className="min-w-0">
          {item.output === "withheld" ? (
            <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
              <WithheldChip
                label={
                  outputWithheld != null
                    ? t("sessions.timeline.outputWithheldSize", { size: formatBytes(outputWithheld) })
                    : t("sessions.timeline.outputWithheld")
                }
              />
              {t("sessions.timeline.detail.outputStayed")}
            </span>
          ) : item.output === "none" ? (
            <span className="text-muted-foreground">{t("sessions.timeline.detail.noOutput")}</span>
          ) : shownOutput ? (
            <div className="grid gap-1.5">
              <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-cap)] bg-surface-1 p-2.5 font-mono text-[13px] leading-relaxed">
                <CallContentText text={shownOutput} />
              </pre>
              <div className="flex items-center gap-3">
                {/* Presenting, the output must not reach the clipboard either. */}
                {promptsHidden ? null : (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={async () => setCopied(await copyTextToClipboard(output ?? ""))}
                >
                  {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                  {copied ? t("sessions.timeline.detail.copied") : t("sessions.timeline.detail.copyOutput")}
                </Button>
                )}
                {shownOutput !== output ? (
                  <span className="text-xs text-ink-2">{t("sessions.timeline.detail.truncated")}</span>
                ) : null}
              </div>
            </div>
          ) : null}
        </dd>
        {item.call_id ? (
          <>
            <dt className="text-xs font-semibold text-ink-2">{t("sessions.timeline.detail.callId")}</dt>
            <dd className="truncate font-mono text-xs">{item.call_id}</dd>
          </>
        ) : null}
      </dl>
      {item.call_id ? <SessionCallContent slug={slug} sessionId={sessionId} callId={item.call_id} /> : null}
    </div>
  );
}
