// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { TiptapEditorHTMLElement } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { skipToken, useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { MessageCircleQuestion } from "lucide-react";
import { Lamp } from "@/components/signal";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useBoard } from "@/features/kanban/api/use-boards";
import { useMembers } from "@/features/members/api/use-members";
import {
  decisionLink,
  decisionPath,
  useDecisionRequestProfile,
  privateFreshness,
  useCenterRefresh,
  type Decision,
} from "./api";
import { accessLost } from "./drafts";
import { decisionRowBoard } from "./decision-links";
import { resolutionKeys } from "@/lib/query-keys";
import { api } from "@/lib/api";
import { isApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";

import {
  SourceDecisionList,
  SourceDecisionPicker,
  useSourceDecisionHistory,
  type DecisionSource as Source,
} from "./SourceDecisionHistory";

function inlineText(node: ProseMirrorNode) {
  if (node.type.name === "mention") {
    return `@${typeof node.attrs.label === "string" ? node.attrs.label : ""}`;
  }
  return node.type.name === "hardBreak" ? "\n" : "";
}

function selectedAsk(button: HTMLElement) {
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  if (
    !range ||
    !button.closest('[role="dialog"]')?.contains(range.commonAncestorContainer)
  )
    return { question: "", person: "", occurrence: 0 };
  const start = range.startContainer;
  const element = start instanceof Element ? start : start.parentElement;
  const editor =
    element?.closest<TiptapEditorHTMLElement>(".ProseMirror")?.editor;
  if (!editor || !editor.view.dom.contains(range.endContainer))
    return { question: "", person: "", occurrence: 0 };
  const from = editor.view.posAtDOM(start, range.startOffset);
  const to = editor.view.posAtDOM(range.endContainer, range.endOffset);
  const doc = editor.state.doc;
  const question = doc.textBetween(from, to, "\n", inlineText).trim();
  const people = new Set<string>();
  doc.nodesBetween(from, to, (node) => {
    if (node.type.name === "mention" && typeof node.attrs.id === "string")
      people.add(node.attrs.id);
  });
  const prefix = doc.textBetween(0, from, "\n", inlineText);
  const selected = question.replace(/\s+/g, " ");
  const occurrence = selected
    ? prefix.replace(/\s+/g, " ").split(selected).length - 1
    : 0;
  return {
    occurrence,
    question,
    person: people.size === 1 ? ([...people][0] ?? "") : "",
  };
}

interface RequestProps {
  source: Source;
  disabled?: boolean;
  verifySourceBoard?: boolean;
  controlsContainer?: HTMLElement;
}

const FIELD_CLASSES = "grid min-w-0 grid-cols-1 gap-[6px] text-small font-semibold text-ink-2";

export function RequestDecision(props: RequestProps) {
  const profile = useDecisionRequestProfile();
  const { slug, board, kind, id } = props.source;
  if (
    !profile ||
    (board === null &&
      (kind !== "note" ||
        profile.workspace_note_decision_requests_available === undefined))
  )
    return null;
  const request = {
    ...props,
    owner: profile.id,
    writer:
      board !== null ||
      profile.workspace_note_decision_requests_available === true,
  };
  const key = JSON.stringify([profile.id, slug, board, kind, id]);
  return props.verifySourceBoard && board ? (
    <BoardCheckedRequest key={key} {...request} board={board} />
  ) : (
    <SourceRequest key={key} {...request} />
  );
}

type OwnedRequest = RequestProps & { owner: string; writer: boolean };

// A board note opened from the workspace reader may have no enclosing board
// state. Only an authorized request entry point needs to load its freeze state.
function BoardCheckedRequest({
  board,
  ...props
}: OwnedRequest & { board: string }) {
  const query = useBoard(props.source.slug, board);
  return (
    <SourceRequest
      {...props}
      disabled={props.disabled || !query.isSuccess || query.data.is_frozen}
    />
  );
}

interface RequestDraft {
  selection: ReturnType<typeof selectedAsk>;
  edits?: { question: string; person: string };
  parked: boolean;
}

function SourceRequest({ source, disabled, owner, writer, controlsContainer }: OwnedRequest) {
  const { t } = useTranslation();
  const workspaceNote = source.board === null;
  const members = useMembers(source.slug, { enabled: workspaceNote && writer });
  const canStart =
    writer &&
    (!workspaceNote ||
      (members.isSuccess &&
        members.data.some(
          (member) =>
            member.user_id === owner &&
            !!member.role &&
            member.role !== "viewer",
        )));
  const button = useRef<HTMLButtonElement>(null);
  const saved = useRef({ question: "", person: "", occurrence: 0 });
  const [draft, setDraft] = useState<RequestDraft | null>(null);
  const [confirmed, setConfirmed] = useState<{ id: string; preview: string }>();
  const base = decisionPath(source.slug, source.board);
  const refresh = useCenterRefresh(owner);
  const history = useSourceDecisionHistory(source, owner);
  if (draft && (!canStart || history.inaccessible)) setDraft(null);
  const first = history.items[0];
  const multiple = history.items.length > 1 || (first && history.next);
  // A replay can confirm a question older than the first page of source history.
  // Re-read that receipt in its own authorization scope before exposing the link.
  const receipt = useQuery({
    ...privateFreshness,
    queryKey: [
      ...resolutionKeys.owner(owner),
      "confirmed-decision",
      base,
      source.kind,
      source.id,
      confirmed?.id,
      confirmed?.preview,
    ],
    queryFn: confirmed
      ? async ({ signal }) => {
          const { data } = await api.get<Decision>(
            base + "/" + encodeURIComponent(confirmed.id),
            { signal },
          );
          return data.id === confirmed.id &&
            data.sender_id === owner &&
            data.workspace === source.slug &&
            decisionRowBoard(data) === source.board &&
            data.source_type === source.kind &&
            data.source_id === source.id
            ? data
            : null;
        }
      : skipToken,
  });
  const canRetryReceipt =
    confirmed &&
    receipt.isError &&
    !accessLost(receipt.error) &&
    !history.inaccessible;
  const target = confirmed
    ? receipt.isSuccess && receipt.isFetchedAfterMount
      ? receipt.data
      : undefined
    : multiple
      ? undefined
      : first;
  useEffect(() => {
    function remember() {
      if (!button.current) return;
      const current = selectedAsk(button.current);
      if (current.question) saved.current = current;
      else if (
        window
          .getSelection()
          ?.anchorNode?.parentElement?.closest(".ProseMirror")
      )
        saved.current = current;
    }
    document.addEventListener("selectionchange", remember);
    return () => document.removeEventListener("selectionchange", remember);
  }, []);
  const controls = (
    <>
      {canStart && !history.inaccessible && (
        <Button
          ref={button}
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onPointerDown={(e) => {
            const current = selectedAsk(e.currentTarget);
            if (current.question) saved.current = current;
          }}
          onClick={() =>
            setDraft(
              draft
                ? { ...draft, parked: false }
                : { selection: saved.current, parked: false },
            )
          }
        >
          <MessageCircleQuestion aria-hidden />
          {t(draft?.parked ? "decision.resumeDraft" : "decision.request")}
        </Button>
      )}
      {target && !history.inaccessible && (
        <Link
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}
          to={decisionLink(source.slug, source.board, target.id)}
        >
          {t("decision.view")}
        </Link>
      )}
      {canRetryReceipt && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={receipt.isFetching}
          onClick={() => void receipt.refetch()}
        >
          {t("decision.retryReceipt")}
        </Button>
      )}
      {first && (multiple || (confirmed && confirmed.id !== first.id)) && (
        <SourceDecisionPicker source={source} owner={owner} />
      )}
      {history.query.isError && !history.inaccessible && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void history.query.refetch()}
        >
          {t("decision.retryHistory")}
        </Button>
      )}
    </>
  );
  // Move only the toolbar. The review and its draft stay with the authorized source.
  return (
    <>
      {controlsContainer ? createPortal(controls, controlsContainer) : controls}
      {draft && !draft.parked && canStart && !disabled && (
        <Review
          source={source}
          initial={draft.selection}
          edits={draft.edits}
          close={(edits) =>
            setDraft((current) =>
              current && edits ? { ...current, edits, parked: true } : null,
            )
          }
          owner={owner}
          history={
            first && <SourceDecisionList source={source} owner={owner} />
          }
          sent={(id, preview) => {
            setConfirmed({ id, preview });
            void refresh();
            setDraft(null);
          }}
        />
      )}
    </>
  );
}

function deliveryLimited(error: unknown) {
  return (
    isApiError(error) &&
    error.status === 429 &&
    error.errorCode === "decision_limit_reached"
  );
}

function Review({
  source,
  initial,
  edits,
  owner,
  history,
  close,
  sent,
}: {
  source: Source;
  initial: RequestDraft["selection"];
  edits: RequestDraft["edits"];
  owner: string;
  history: ReactNode;
  close: (edits?: RequestDraft["edits"]) => void;
  sent: (id: string, preview: string) => void;
}) {
  const { t } = useTranslation();
  const recipientId = useId();
  const members = useMembers(source.slug);
  const [showHistory, setShowHistory] = useState(false);
  const [question, setQuestion] = useState(edits?.question ?? initial.question);
  const [person, setPerson] = useState(edits?.person ?? initial.person);
  const [canKeep, setCanKeep] = useState(!!edits);
  const reviewId = useId();
  const [revision, setRevision] = useState(0);
  const base = decisionPath(source.slug, source.board);
  const eligible =
    members.isSuccess &&
    members.data.some((m) => m.user_id === person && person !== owner);
  const [stable, setStable] = useState(question);
  useEffect(() => {
    const timer = setTimeout(() => setStable(question), 250);
    return () => clearTimeout(timer);
  }, [question]);
  const preview = useQuery({
    queryKey: [
      "decision-preview",
      reviewId,
      owner,
      base,
      source.kind,
      source.id,
      initial.question,
      initial.occurrence,
      person,
      stable,
      revision,
    ],
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    enabled: eligible && !!question.trim() && stable === question,
    queryFn: async ({ signal }) =>
      (
        await api.post<{
          id: string;
          question: string;
          responder_id: string;
          source_title: string;
        }>(
          base + "/previews",
          {
            source_type: source.kind,
            source_id: source.id,
            responder_id: person,
            question: stable,
            selection: initial.question || undefined,
            occurrence: initial.occurrence,
          },
          { signal },
        )
      ).data,
  });
  const send = useMutation({
    mutationFn: async (id: string) =>
      (await api.post<{ id: string }>(base + "/previews/" + id + "/confirm"))
        .data,
    onSuccess: (decision, preview) => sent(decision.id, preview),
    onError: (error) => {
      if (deliveryLimited(error)) setCanKeep(true);
      if (isApiError(error) && [404, 409].includes(error.status))
        setRevision((n) => n + 1);
    },
  });
  const cancel = useMutation({
    mutationFn: async (_action: "keep" | "discard") => {
      if (preview.data) await api.delete(base + "/previews/" + preview.data.id);
    },
    onSettled: (_data, _error, action) =>
      close(action === "keep" ? { question, person } : undefined),
  });
  const busy = send.isPending || cancel.isPending;
  const ready =
    eligible &&
    preview.isSuccess &&
    preview.data.question === question &&
    preview.data.responder_id === person;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) cancel.mutate(canKeep ? "keep" : "discard");
      }}
    >
      <DialogContent className="grid-cols-1 [overflow-wrap:anywhere]">
        <DialogTitle>{t("decision.request")}</DialogTitle>
        <p className="text-[13.5px] leading-5 text-ink-2">
          {t(
            source.board === null
              ? "decision.workspaceNoteSource"
              : "decision.source",
            {
              title: preview.data?.source_title ?? source.title,
            },
          )}
        </p>
        <label className={FIELD_CLASSES}>
          {t("decision.question")}
          <Textarea
            value={question}
            maxLength={4000}
            disabled={busy}
            className="min-h-28 bg-background font-prose text-[17px] leading-[26px]"
            onChange={(e) => {
              if (send.isError) send.reset();
              setQuestion(e.target.value);
            }}
          />
        </label>
        {/* A sibling label, not a wrapping one: the trigger's name is the label's words and then
            the person it shows, and a wrapping label would read that person twice. */}
        <div className={FIELD_CLASSES}>
          <label htmlFor={recipientId}>{t("decision.recipient")}</label>
          <Select
            value={person}
            onValueChange={(value) => {
              if (send.isError) send.reset();
              setPerson(value);
            }}
          >
            <SelectTrigger id={recipientId} disabled={busy} className="h-[36px] bg-background font-medium">
              <SelectValue placeholder={t("decision.choose")} />
            </SelectTrigger>
            <SelectContent>
              {members.data
                ?.filter((m) => m.user_id !== owner)
                .map((m) => (
                  <SelectItem key={m.user_id} value={m.user_id}>
                    {m.name} ({m.email})
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-small text-ink-2">
          {t("decision.audience")}
        </p>
        {(send.isError || preview.isError || members.isError) && (
          <p role="alert" className="flex items-center gap-[8px] text-body text-failure">
            <Lamp kind="failure" />
            {t(
              deliveryLimited(send.error)
                ? "decision.limit"
                : "decision.reviewAgain",
            )}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => cancel.mutate("discard")}
          >
            {t(canKeep ? "decision.discardDraft" : "common.cancel")}
          </Button>
          {canKeep && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => cancel.mutate("keep")}
            >
              {t("decision.keepDraft")}
            </Button>
          )}
          <Button
            disabled={!ready || busy}
            onClick={() => {
              if (ready) send.mutate(preview.data.id);
            }}
          >
            {t("decision.send")}
          </Button>
        </div>
        {history && (
          <details
            onToggle={(event) => setShowHistory(event.currentTarget.open)}
          >
            <summary className="min-h-[44px] cursor-pointer content-center rounded-sm text-body font-semibold text-ink-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              {t("decision.history")}
            </summary>
            {showHistory && history}
          </details>
        )}
      </DialogContent>
    </Dialog>
  );
}
