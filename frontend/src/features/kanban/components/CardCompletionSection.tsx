// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useWorkspaceAdmin } from "@/hooks/useWorkspaceAdmin";
import { useCardCompletion, useCompletionPolicy, useUpdateCardCompletion } from "../api/use-completion";
import type { CompletionMode, CompletionStatus } from "@/types/completion";
import { buildNoteLink } from "@/features/notes/utils/note-link";
import { Row, RowList, StatusLabel, type LampKind } from "@/components/signal";
import { sheetLink, sheetSectionTitle } from "./card-sheet/sheet-styles";
import { SheetWhen } from "./card-sheet/SheetWhen";

// Waiting on a reviewer, a merge or a validator is "in review", not waiting on the reader.
const CANDIDATE_LAMP: Record<CompletionStatus, LampKind> = {
  awaiting_review: "review",
  awaiting_merge: "review",
  awaiting_validation: "review",
  accepted: "done",
  failed: "failure",
  stale: "idle",
};

const ATTEMPT_LAMP: Record<string, LampKind> = {
  passed: "done",
  failed: "failure",
  rejected: "failure",
  leased: "live",
  claimed: "live",
};

interface Props { slug: string; boardId: string; cardId: string; isFrozen?: boolean }
export function CardCompletionSection(props: Props) {
  const policy = useCompletionPolicy(props.slug, props.boardId);
  if (!policy.data?.effective_policy) return null;
  return <CompletionDetails key={props.cardId} {...props} evidenceEnabled={policy.data.effective_policy.evidence_only.enabled} />;
}
function CompletionDetails({ slug, boardId, cardId, isFrozen, evidenceEnabled }: Props & { evidenceEnabled: boolean }) {
  const { t } = useTranslation();
  const { isAdmin } = useWorkspaceAdmin(slug);
  const completion = useCardCompletion(slug, boardId, cardId);
  const update = useUpdateCardCompletion(slug, boardId, cardId);
  const [mode, setMode] = useState<CompletionMode | null>(null);
  const data = completion.data;
  const candidate = data?.candidate;
  const value = mode ?? data?.completion_mode ?? "source";
  // Rules and rows, no box: this section sits among the Execution tab's other sections.
  return <section aria-label={t("completionPolicy.title")} className="grid gap-[8px] text-body">
    <h3 className={sheetSectionTitle}>{t("completionPolicy.title")}</h3>
    {completion.isPending && <p role="status" className="text-muted-foreground">{t("common.loading")}</p>}
    {completion.isError && <div role="alert" className="flex flex-wrap items-center gap-x-[12px] gap-y-[6px]"><StatusLabel kind="failure">{t("completionPolicy.loadFailed")}</StatusLabel><Button type="button" size="sm" variant="outline" onClick={() => void completion.refetch()}>{t("completionPolicy.reload")}</Button></div>}
    {data && <>
      <p role="status">
        {candidate
          ? <StatusLabel kind={CANDIDATE_LAMP[candidate.status] ?? "idle"}>{t(`completionPolicy.status.${candidate.status}`)}</StatusLabel>
          : <span className="text-muted-foreground">{t("completionPolicy.noCandidate")}</span>}
      </p>
      {candidate?.summary && <p className="whitespace-pre-wrap break-words text-ink-2">{candidate.summary}</p>}
      {candidate && <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-[12px] gap-y-[2px] text-small">
        <dt className="text-ink-2">{t("completionPolicy.sourceRevision")}</dt><dd className="break-all font-data text-figure">{candidate.source_sha}</dd>
        {candidate.merge_sha && <><dt className="text-ink-2">{t("completionPolicy.mergedRevision")}</dt><dd className="break-all font-data text-figure">{candidate.merge_sha}</dd></>}
      </dl>}
      {(candidate?.status === "failed" || candidate?.status === "stale") && <div className="grid justify-items-start gap-[6px]">
        <p className="text-small text-ink-2">{t("completionPolicy.retryHint")}</p>
        {candidate.status === "failed" && <Button type="button" size="sm" variant="outline" disabled={isFrozen || update.isPending} onClick={() => update.mutate("retry")}>{t("completionPolicy.retry")}</Button>}
      </div>}
      {(candidate?.status === "awaiting_review" || candidate?.status === "awaiting_validation") && data.attempts.some((attempt) => attempt.status === "claimed") && <div className="grid justify-items-start gap-[6px]">
        <p className="text-small text-ink-2">{t("completionContext.recheckHint")}</p>
        <Button type="button" size="sm" variant="outline" disabled={isFrozen || update.isPending} onClick={() => update.mutate("retry")}>{t("completionContext.recheck")}</Button>
      </div>}
      {data.attempts.length > 0 && (
        <details className="text-small">
          <summary className={`${sheetLink} inline-flex min-h-[32px] cursor-pointer items-center font-semibold max-sm:min-h-[44px]`}>{t("completionPolicy.history")}</summary>
          <RowList className="mt-[6px] border-t border-border">
            {data.attempts.map((attempt) => (
              <Row key={attempt.id} className="content-start gap-y-[6px] break-words py-[10px]">
                <div className="flex flex-wrap items-baseline gap-x-[12px] gap-y-[2px]">
                  <span className="font-semibold text-foreground">{t(`completionPolicy.attemptKinds.${attempt.kind}`, { defaultValue: attempt.kind })}</span>
                  <StatusLabel kind={ATTEMPT_LAMP[attempt.status] ?? "idle"}>{t(`completionPolicy.attemptStatuses.${attempt.status}`, { defaultValue: attempt.status })}</StatusLabel>
                  <span className="text-small text-muted-foreground"><SheetWhen at={attempt.created_at} /></span>
                </div>
                {attempt.result?.receipt?.status === "rejected" && <p className="text-ink-2">{t("completionContext.rejectedResult")}</p>}
                {!!attempt.result?.receipt?.changed_sources?.length && <div>
                  <p className="font-semibold">{t("completionContext.changedInputs")}</p>
                  <ul>{attempt.result.receipt.changed_sources.map((source) => <li key={`${source.kind}:${source.id}`}>
                    {t(`completionContext.sourceKinds.${source.kind}`, { defaultValue: source.kind })}: {source.kind === "note"
                      ? <Link className={sheetLink} to={buildNoteLink({ slug, noteId: source.id })}>{source.id}</Link>
                      : source.kind === "definition"
                        ? <Link className={sheetLink} to={`/${slug}/boards/${source.id}/definitions`}>{source.id}</Link>
                        : source.id} · {t(`completionContext.changes.${source.change}`)}
                  </li>)}</ul>
                </div>}
                {attempt.result?.summary && <p className="whitespace-pre-wrap text-ink-2">{attempt.result.summary}</p>}
                {!!attempt.result?.checks?.length && (
                  <ul className="grid gap-[8px]">
                    {attempt.result.checks?.map((check) => (
                      <li key={check.id} className="grid gap-[2px]">
                        <p><strong className="font-semibold">{check.id}</strong> · {t("completionPolicy.checkExitCode", { code: check.exit_code })}</p>
                        <p className="break-all font-data text-figure text-muted-foreground">{check.source_sha}</p>
                        {check.output && <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-cap)] bg-surface-2 px-[10px] py-[8px] font-mono text-figure">{check.output}</pre>}
                      </li>
                    ))}
                  </ul>
                )}
              </Row>
            ))}
          </RowList>
        </details>
      )}
      {isAdmin ? <div className="mt-[4px] grid justify-items-start gap-[6px] border-t border-border pt-[12px]">
        <label className="grid w-full gap-[4px] text-fine font-semibold text-ink-2">{t("completionPolicy.mode")}<select value={value} disabled={isFrozen || update.isPending} className="block h-[36px] w-full rounded-[var(--radius-cap)] border border-control bg-background px-[8px] text-body font-normal text-foreground focus-visible:outline-2 focus-visible:outline-ring" onChange={(event) => setMode(event.target.value as CompletionMode)}>
          <option value="source">{t("completionPolicy.modes.source")}</option>
          <option value="evidence_only" disabled={!evidenceEnabled}>{t("completionPolicy.modes.evidence_only")}</option>
        </select></label>
        <p className="text-small text-ink-2">{t("completionPolicy.modeHint")}</p>
        <Button type="button" size="sm" variant="outline" disabled={isFrozen || update.isPending || value === data.completion_mode} onClick={() => update.mutate(value, { onSuccess: () => setMode(null) })}>{t("completionPolicy.applyMode")}</Button>
      </div> : <p className="text-small text-ink-2">{t(`completionPolicy.modes.${data.completion_mode}`)}</p>}
    </>}
    {update.isError && <p role="alert"><StatusLabel kind="failure">{t("completionPolicy.mutationFailed")}</StatusLabel></p>}
  </section>;
}
