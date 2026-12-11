// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { TiptapEditorHTMLElement } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { skipToken, useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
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
}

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

function SourceRequest({ source, disabled, owner, writer }: OwnedRequest) {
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
  const [draft, setDraft] = useState<typeof saved.current | null>(null);
  const [confirmed, setConfirmed] = useState<{ id: string; preview: string }>();
  const base = decisionPath(source.slug, source.board);
  const refresh = useCenterRefresh(owner);
  const history = useSourceDecisionHistory(source, owner);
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
    confirmed && receipt.isError && !accessLost(receipt.error) && !history.inaccessible;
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
  return (
    <>
      {canStart && (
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
          onClick={() => setDraft({ ...saved.current })}
        >
          {t("decision.request")}
        </Button>
      )}
      {target && !history.inaccessible && (
        <Link
          className={buttonVariants({ variant: "ghost", size: "sm" })}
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
      {draft && canStart && !disabled && (
        <Review
          source={source}
          initial={draft}
          close={() => setDraft(null)}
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

function Review({
  source,
  initial,
  owner,
  history,
  close,
  sent,
}: {
  source: Source;
  initial: { question: string; person: string; occurrence: number };
  owner: string;
  history: ReactNode;
  close: () => void;
  sent: (id: string, preview: string) => void;
}) {
  const { t } = useTranslation();
  const members = useMembers(source.slug);
  const [showHistory, setShowHistory] = useState(false);
  const [question, setQuestion] = useState(initial.question);
  const [person, setPerson] = useState(initial.person);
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
      if (isApiError(error) && [404, 409].includes(error.status))
        setRevision((n) => n + 1);
    },
  });
  const cancel = useMutation({
    mutationFn: async () => {
      if (preview.data) await api.delete(base + "/previews/" + preview.data.id);
    },
    onSettled: close,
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
        if (!open && !busy) cancel.mutate();
      }}
    >
      <DialogContent className="grid-cols-1 [overflow-wrap:anywhere]">
        <DialogTitle>{t("decision.request")}</DialogTitle>
        <p>
          {t(
            source.board === null
              ? "decision.workspaceNoteSource"
              : "decision.source",
            {
              title: preview.data?.source_title ?? source.title,
            },
          )}
        </p>
        <label className="grid min-w-0 grid-cols-1 gap-1">
          {t("decision.question")}
          <textarea
            value={question}
            maxLength={4000}
            disabled={busy}
            className="w-full min-w-0 rounded-md border bg-background p-2"
            onChange={(e) => setQuestion(e.target.value)}
          />
        </label>
        <label className="grid min-w-0 grid-cols-1 gap-1">
          {t("decision.recipient")}
          <select
            className="w-full min-w-0 rounded-md border bg-background p-2"
            value={person}
            disabled={busy}
            onChange={(e) => setPerson(e.target.value)}
          >
            <option value="">{t("decision.choose")}</option>
            {members.data
              ?.filter((m) => m.user_id !== owner)
              .map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.name} ({m.email})
                </option>
              ))}
          </select>
        </label>
        <p className="text-sm text-muted-foreground">
          {t("decision.audience")}
        </p>
        {(send.isError || preview.isError || members.isError) && (
          <p role="alert">
            {t(
              isApiError(send.error) && send.error.status === 429
                ? "decision.limit"
                : "decision.reviewAgain",
            )}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => cancel.mutate()}
          >
            {t("common.cancel")}
          </Button>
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
            <summary>{t("decision.history")}</summary>
            {showHistory && history}
          </details>
        )}
      </DialogContent>
    </Dialog>
  );
}
