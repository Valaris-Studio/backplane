// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, History, Link2 } from "lucide-react";
import { toast } from "sonner";
import { InfoTooltip } from "@/components/shared/InfoTooltip";
import { EmptyState } from "@/components/layout/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCurrentUser, useCurrentUserIdentity } from "@/features/notifications/api/use-current-user";
import { isApiError } from "@/lib/api-error";
import { copyTextToClipboard } from "@/lib/clipboard";
import { formatExactDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Note } from "@/types/note";
import { useNoteHistory } from "../api/use-note-history";
import type { NoteRevisionSummary } from "../api/note-history-types";
import { groupNoteRevisions } from "../utils/note-history-groups";
import { buildNoteLink } from "../utils/note-link";
import { NoteComparison } from "./NoteComparison";

function RevisionFacts({ revision }: { revision: NoteRevisionSummary }) {
  const { t } = useTranslation();
  const actor = revision.actor;
  const name = [actor?.user_name, actor?.agent_name, actor?.api_key_name].filter(Boolean).join(" · ")
    || actor?.user_id || actor?.agent_id || actor?.api_key_id || t("notes.history.unknownActor");
  return <div className="space-y-1 text-xs text-muted-foreground">
    <p className="break-words text-foreground">{name}</p>
    <time dateTime={revision.recorded_at} className="block tabular-nums">{formatExactDateTime(revision.recorded_at, { seconds: true })}</time>
    <p title={revision.channel === "mcp_reported" ? t("notes.history.channelMcpHelp") : undefined}>{t(`notes.history.operations.${revision.operation}`, { defaultValue: revision.operation })} · {t(revision.channel === "mcp_reported" ? "notes.history.channelMcp" : "notes.history.channelUnconfirmed")}</p>
    {revision.changed_fields.length > 0 && <p>{t("notes.history.changed", {
      fields: revision.changed_fields.map((field) => t(`notes.comparison.fields.${field}`, { defaultValue: field })).join(", "),
    })}</p>}
    {revision.capture_kind === "baseline" && <p>{t("notes.history.baseline")}</p>}
    {revision.capture_kind === "gap_baseline" && <p>{t("notes.history.gapBaseline")}</p>}
    {actor && <details>
      <summary className="cursor-pointer py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t("notes.history.actorDetails")}</summary>
      <dl className="space-y-1 py-1">{Object.entries(actor).filter(([key, value]) => value && !key.endsWith("_name")).map(([key, value]) => <div key={key}>
        <dt>{t(`notes.history.actorFields.${key}`, { defaultValue: key })}</dt><dd className="break-all text-foreground">{value}</dd>
      </div>)}</dl>
    </details>}
  </div>;
}

function RevisionRow({ revision, selected, onSelect }: {
  revision: NoteRevisionSummary; selected: boolean; onSelect: (revision: NoteRevisionSummary) => void;
}) {
  const { t } = useTranslation();
  return <div className={cn("space-y-1 rounded-[var(--radius-cap)] border border-transparent px-3 py-2", selected && "border-control bg-surface-1")}>
    <button type="button" aria-pressed={selected} onClick={() => onSelect(revision)}
      className={cn("min-h-[44px] w-full rounded-sm text-left text-body font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", selected && "font-bold")}>
      {t("notes.history.revision", { revision: revision.revision })}
    </button>
    <RevisionFacts revision={revision} />
  </div>;
}

// The history sits in a dialog whose title is the h2, so its states take an h3.
function HistoryLoadError({ retry }: { retry: () => void }) {
  const { t } = useTranslation();
  return <EmptyState variant="error" headingLevel={3} className="py-4"
    title={t("notes.history.loadErrorTitle")} description={t("notes.history.loadError")} onRetry={retry} />;
}

function HistoryUnavailable({ message, onClose }: { message: "accessLost" | "revisionUnavailable"; onClose: () => void }) {
  const { t } = useTranslation();
  // Not an error, but it can replace an open history, so it is spoken as a status.
  return <div role="status"><EmptyState headingLevel={3} className="py-4"
    title={t(message === "accessLost" ? "notes.history.unavailableTitle" : "notes.history.revisionUnavailableTitle")}
    description={t(`notes.history.${message}`)}
    action={<Button type="button" variant="outline" onClick={onClose}>{t("common.close")}</Button>} /></div>;
}

function HistoryLoading({ rows = 3 }: { rows?: number }) {
  const { t } = useTranslation();
  return <SkeletonRegion label={t("notes.history.loading")} className="grid gap-3 py-4">
    {Array.from({ length: rows }, (_, index) => <Skeleton key={index} className="h-[44px] w-full" />)}
  </SkeletonRegion>;
}

function HistoryReader({ note, slug, viewerId, linkedRevision, onClose }: {
  note: Pick<Note, "id" | "board_id">; slug: string; viewerId: string; linkedRevision?: number; onClose: () => void;
}) {
  const { t } = useTranslation();
  const history = useNoteHistory(slug, note.board_id, note.id, viewerId, linkedRevision);
  const groups = useMemo(() => groupNoteRevisions(history.revisions), [history.revisions]);
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  const comparisonId = useId();
  const snapshot = !history.snapshot.isError ? history.snapshot.data : undefined;

  const ownerBoard = linkedRevision === undefined ? note.board_id : history.current.data?.board_id;
  const comparingCurrent = history.selection?.mode === "current"
    && (linkedRevision === undefined || history.selection.to === history.currentRevision);

  async function copyRevision(revision: number) {
    const path = buildNoteLink({ slug, boardId: ownerBoard ?? undefined, noteId: note.id, revision });
    if (await copyTextToClipboard(new URL(path, window.location.origin).href)) toast.success(t("notes.actions.linkCopied"));
  }

  if (history.accessLost) {
    return <HistoryUnavailable message={linkedRevision === undefined ? "accessLost" : "revisionUnavailable"} onClose={onClose} />;
  }

  if (ownerBoard === undefined) {
    return history.current.isError
      ? <HistoryLoadError retry={() => void history.current.refetch()} />
      : <HistoryLoading />;
  }

  return <div className="min-w-0 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
      <p className="text-xs text-muted-foreground">{t(linkedRevision === undefined ? "notes.comparison.savedOnly" : "notes.history.retention")}</p>
      <Button variant="ghost" size="sm" className="min-h-[44px]" disabled={history.list.isFetching || history.current.isFetching} onClick={() => void history.refresh()}>
        {t("notes.history.refresh")}
      </Button>
    </div>
    {history.hasChanges && <p role="status" className="text-body">{t("notes.history.newChanges")}</p>}
    {linkedRevision === undefined && history.list.isPending ? <HistoryLoading />
      : linkedRevision === undefined && history.list.isError ? <HistoryLoadError retry={() => void history.list.refetch()} />
      : linkedRevision === undefined && !history.revisions.length
        ? <EmptyState headingLevel={3} className="py-4" title={t("notes.history.emptyTitle")} description={t("notes.history.empty")} />
      : <div className={cn("grid min-w-0 gap-5", linkedRevision === undefined && "md:grid-cols-[minmax(13rem,17rem)_minmax(0,1fr)]")}>
        {linkedRevision === undefined && <div className="max-h-72 min-w-0 overflow-y-auto overscroll-contain md:max-h-[65dvh] md:border-r md:border-border/70 md:pr-4">
          <div className="space-y-2">{groups.map((group) => group.length === 1
            ? <RevisionRow key={group[0].revision} revision={group[0]} selected={history.selection?.selected === group[0].revision} onSelect={history.selectRevision} />
            : <div key={group[0].revision} className="space-y-1">
              <button type="button" aria-expanded={expanded.has(group[0].revision)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[var(--radius-cap)] px-3 text-left text-body font-medium transition-colors duration-150 ease-out hover:bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setExpanded((previous) => {
                  const next = new Set(previous);
                  if (next.has(group[0].revision)) next.delete(group[0].revision); else next.add(group[0].revision);
                  return next;
                })}>
                {t("notes.history.group", { count: group.length })}
                <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0", expanded.has(group[0].revision) && "rotate-180")} />
              </button>
              {!expanded.has(group[0].revision) && <div className="px-3 pb-2"><RevisionFacts revision={group[0]} /></div>}
              {expanded.has(group[0].revision) && group.map((revision) => <RevisionRow key={revision.revision} revision={revision}
                selected={history.selection?.selected === revision.revision} onSelect={history.selectRevision} />)}
            </div>)}</div>
          {history.list.hasNextPage && <Button variant="outline" size="sm" className="my-3 min-h-[44px] w-full whitespace-normal"
            disabled={history.list.isFetchingNextPage} onClick={() => void history.list.fetchNextPage()}>{t("notes.history.loadMore")}</Button>}
        </div>}
        <section id={comparisonId} className="min-w-0 space-y-4">
          {!history.selection ? <p className="py-5 text-body text-muted-foreground">{t("notes.history.select")}</p> : <>
            <div className="flex flex-wrap gap-2">
              <Button variant={history.selection.mode !== "current" ? "secondary" : "ghost"} size="sm" className="min-h-[44px]"
                aria-pressed={history.selection.mode !== "current"} onClick={linkedRevision === undefined ? history.compareWithPrevious : history.showLinkedRevision}>
                {linkedRevision === undefined ? t("notes.comparison.previous") : t("notes.history.revision", { revision: linkedRevision })}
              </Button>
              <Button variant={comparingCurrent ? "secondary" : "ghost"} size="sm" className="min-h-[44px]"
                aria-pressed={comparingCurrent} disabled={!history.currentVerified} onClick={history.compareWithCurrent}>
                {t("notes.comparison.current")}{history.currentRevision !== null && ` · ${t("notes.history.revision", { revision: history.currentRevision })}`}
              </Button>
              {snapshot && <Button type="button" variant="ghost" size="sm" className="min-h-[44px] gap-1.5"
                onClick={() => void copyRevision(history.selection!.selected)}>
                <Link2 aria-hidden="true" className="size-3.5" />{t("notes.history.copyRevisionLink", { revision: history.selection.selected })}
              </Button>}
            </div>
            {!history.currentVerified && <p className="text-xs text-muted-foreground">{t(history.current.isError ? "notes.history.currentError" : "notes.comparison.currentUnrecorded")}</p>}
            {history.snapshot.isPending ? <HistoryLoading rows={2} />
              : history.snapshot.isError ? <HistoryLoadError retry={() => void history.snapshot.refetch()} />
              : snapshot && <NoteComparison before={"before" in snapshot ? snapshot.before : undefined}
                after={"after" in snapshot ? snapshot.after : snapshot} identity={`${viewerId}/${slug}/${note.board_id ?? "workspace"}/${note.id}`} />}
          </>}
        </section>
      </div>}
  </div>;
}

export function LinkedNoteRevision({ slug, boardId, noteId, revision, onClose }: {
  slug: string; boardId?: string; noteId: string | null; revision: number | null; onClose: () => void;
}) {
  const { t } = useTranslation();
  const currentUser = useCurrentUser();
  const viewerId = useCurrentUserIdentity();
  const identityDenied = isApiError(currentUser.error) && [401, 403, 404].includes(currentUser.error.status);
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-w-6xl gap-4 p-4 sm:p-6">
      <DialogHeader><DialogTitle>{t("notes.history.action")}</DialogTitle></DialogHeader>
      {!noteId || revision === null || identityDenied
        ? <HistoryUnavailable message="revisionUnavailable" onClose={onClose} />
        : !viewerId && currentUser.isError ? <HistoryLoadError retry={() => void currentUser.refetch()} />
        : !viewerId ? <HistoryLoading rows={2} />
        : <HistoryReader key={JSON.stringify([viewerId, slug, boardId, noteId, revision])} slug={slug}
          note={{ id: noteId, board_id: boardId ?? null }} viewerId={viewerId} linkedRevision={revision} onClose={onClose} />}
    </DialogContent>
  </Dialog>;
}

function HistoryDisclosure({ note, slug, viewerId }: { note: Note; slug: string; viewerId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreSheet = useRef<(() => void) | null>(null);
  const retentionId = useId();

  function changeOpen(next: boolean) {
    if (next) {
      trigger.current?.focus({ preventScroll: true });
      const sheet = trigger.current?.closest<HTMLElement>('[role="dialog"]');
      if (sheet && !restoreSheet.current) {
        const attributes = ["inert", "aria-hidden"].map((name) => [name, sheet.getAttribute(name)] as const);
        sheet.setAttribute("inert", "");
        sheet.setAttribute("aria-hidden", "true");
        restoreSheet.current = () => {
          attributes.forEach(([name, value]) => value === null ? sheet.removeAttribute(name) : sheet.setAttribute(name, value));
          restoreSheet.current = null;
        };
      }
    } else {
      // Restore the sheet before the existing dialog trap returns focus.
      restoreSheet.current?.();
      queueMicrotask(() => trigger.current?.focus({ preventScroll: true }));
    }
    setOpen(next);
  }

  useEffect(() => () => restoreSheet.current?.(), []);

  // One line: the retention sentence is the action's description and sits behind the ⓘ control.
  return <div className="flex items-center gap-1">
    <button ref={trigger} type="button" aria-describedby={retentionId} aria-haspopup="dialog" onClick={() => changeOpen(true)}
      className="inline-flex min-h-[44px] items-center gap-2.5 rounded-sm text-small text-foreground underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-[32px]">
      <History aria-hidden="true" className="size-4 text-ink-2" />{t("notes.history.action")}
    </button>
    <InfoTooltip text={t("notes.history.retention")} side="top" />
    <p id={retentionId} className="sr-only">{t("notes.history.retention")}</p>
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent aria-hidden={!open || undefined} inert={!open} className="max-w-6xl gap-4 p-4 sm:p-6">
        <DialogHeader><DialogTitle>{t("notes.history.action")}</DialogTitle></DialogHeader>
        {open && <HistoryReader note={note} slug={slug} viewerId={viewerId} onClose={() => changeOpen(false)} />}
      </DialogContent>
    </Dialog>
  </div>;
}

export function NoteHistory({ note, slug }: { note: Note; slug: string }) {
  useCurrentUser();
  const viewerId = useCurrentUserIdentity();
  if (!viewerId) return null;
  return <HistoryDisclosure key={`${viewerId}/${slug}/${note.board_id ?? "workspace"}/${note.id}`}
    note={note} slug={slug} viewerId={viewerId} />;
}
