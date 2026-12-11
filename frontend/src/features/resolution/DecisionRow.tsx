// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { resolutionKeys } from "@/lib/query-keys";
import { useDomainSync } from "@/hooks/useDomainSync";
import { Button } from "@/components/ui/button";
import { decisionRowBoard } from "./decision-links";
import { PageStatus } from "./CenterPage";
import { accessLost, useResolutionDrafts } from "./drafts";
import {
  decisionPath,
  decisionOrigin,
  outcomeAttribution,
  privateFreshness,
  useBoardFreezeRefresh,
  useDecisionRequestOwner,
  type Decision,
} from "./api";

export function DecisionBadge({
  workspace,
  membership,
}: {
  workspace?: string;
  membership?: string[];
}) {
  const owner = useDecisionRequestOwner();
  const key = resolutionKeys.count(owner ?? "", workspace, membership);
  useDomainSync("notification", key, { event: "notification.created" });
  useBoardFreezeRefresh(key);
  const count = useQuery({
    ...privateFreshness,
    queryKey: key,
    enabled: !!owner,
    queryFn: async ({ signal }) => {
      const { data } = await api.get<{ count: number; workspace?: string }>(
        "/me/resolution-center/question-count",
        { signal, params: { workspace: workspace || undefined } },
      );
      // A reader predating the workspace filter can return a global count.
      return workspace && data.workspace !== workspace ? 0 : data.count;
    },
  });
  return owner &&
    count.isSuccess &&
    count.isFetchedAfterMount &&
    count.data > 0 ? (
    <span className="rounded-full bg-secondary px-2 text-xs">{count.data}</span>
  ) : null;
}

type DecisionLocation = {
  owner: string;
  workspace: string;
  board: string | null;
  id: string;
};

function useDecisionDetail({ owner, workspace, board, id }: DecisionLocation) {
  const drafts = useResolutionDrafts();
  const detail = useQuery({
    ...privateFreshness,
    queryKey: resolutionKeys.decision(owner, workspace, board, id),
    queryFn: async ({ signal }) => {
      const { data } = await api.get<Decision>(
        decisionPath(workspace, board) + "/" + encodeURIComponent(id),
        { signal },
      );
      if (
        data.id !== id ||
        data.workspace !== workspace ||
        decisionRowBoard(data) !== board ||
        (owner !== data.sender_id && owner !== data.responder_id)
      ) {
        throw new ApiError("Decision unavailable", 404);
      }
      return data;
    },
  });
  useEffect(() => {
    const draft = drafts.answers.get(id);
    if (
      draft?.workspace === workspace &&
      draft.board === board &&
      (accessLost(detail.error) || detail.data?.outcome)
    ) {
      drafts.answers.delete(id);
    }
  }, [detail.error, detail.data?.outcome, drafts, workspace, board, id]);
  return detail;
}

// A draft can move between actionable and paused queues, or fall outside a page.
// Only the authorized decision itself can establish that the draft has expired.
export function DecisionDraftAccess(location: DecisionLocation) {
  useDecisionDetail(location);
  return null;
}

export function DecisionDetail(location: DecisionLocation) {
  const detail = useDecisionDetail(location);
  return detail.isSuccess && detail.isFetchedAfterMount ? (
    <DecisionRow owner={location.owner} item={detail.data} />
  ) : (
    <PageStatus loading={detail.isPending} error={detail.error} />
  );
}

export function DecisionRow({
  owner,
  item,
}: {
  owner: string;
  item: Decision;
}) {
  const board = decisionRowBoard(item);
  if (board === undefined) return <PageStatus loading={false} />;
  return <AuthorizedDecision owner={owner} item={item} board={board} />;
}

function AuthorizedDecision({
  owner,
  item,
  board,
}: {
  owner: string;
  item: Decision;
  board: string | null;
}) {
  const { t } = useTranslation();
  const drafts = useResolutionDrafts();
  const requester = owner === item.sender_id;
  const [resolving, setResolving] = useState(
    () => !!drafts.answers.get(item.id)?.requesterNote,
  );
  const [text, setText] = useState(
    () => drafts.answers.get(item.id)?.text ?? "",
  );
  function editText(value: string) {
    if (value)
      drafts.answers.set(item.id, {
        workspace: item.workspace,
        board,
        text: value,
        requesterNote: requester,
      });
    else drafts.answers.delete(item.id);
    setText(value);
  }
  const client = useQueryClient();
  const respond = useMutation({
    gcTime: 0,
    mutationFn: async (outcome: "answered" | "declined" | "resolved") => {
      const path = decisionPath(item.workspace, board) + "/" + item.id;
      if (outcome === "resolved")
        return api.post(path + "/resolve", { note: text.trim() ? text : null });
      return api.post(
        path + "/response",
        outcome === "answered" ? { outcome, answer: text } : { outcome },
      );
    },
    onSuccess: () => {
      editText("");
      setResolving(false);
    },
    onError: (error) => {
      if (accessLost(error)) editText("");
    },
    onSettled: () =>
      client.invalidateQueries({ queryKey: resolutionKeys.owner(owner) }),
  });
  return (
    <article className="grid gap-2 rounded-lg border p-3">
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere] font-medium">
        {item.question}
      </p>
      <p className="text-sm text-muted-foreground">
        {t("decision.fromTo", {
          from: item.sender_name,
          to: item.responder_name,
        })}{" "}
        ·{" "}
        <Link className="underline" to={decisionOrigin(item, board)}>
          {item.source_title || t("decision.openSource")}
        </Link>
      </p>
      {item.outcome ? (
        <>
          <p>{outcomeAttribution(item, t)}</p>
          {(item.resolution_note || item.answer) && (
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
              {item.outcome === "resolved" ? item.resolution_note : item.answer}
            </p>
          )}
        </>
      ) : item.board_frozen ? (
        <p>{t("decision.frozen")}</p>
      ) : owner === item.responder_id ? (
        <>
          <label className="grid gap-1">
            {t("decision.yourAnswer")}
            <textarea
              className="rounded-md border bg-background p-2"
              maxLength={10000}
              value={text}
              onChange={(e) => editText(e.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={!text.trim() || respond.isPending}
              onClick={() => respond.mutate("answered")}
            >
              {t("decision.answer")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={respond.isPending}
              onClick={() => respond.mutate("declined")}
            >
              {t("decision.decline")}
            </Button>
          </div>
          {respond.isError && <p role="alert">{t("resolution.unavailable")}</p>}
        </>
      ) : requester && item.can_resolve ? (
        resolving ? (
          <>
            <label className="grid gap-1">
              {t("decision.resolutionNote")}
              <textarea
                className="rounded-md border bg-background p-2"
                maxLength={10000}
                value={text}
                disabled={respond.isPending}
                onChange={(e) => editText(e.target.value)}
              />
            </label>
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={respond.isPending}
                onClick={() => respond.mutate("resolved")}
              >
                {t("decision.markResolved")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={respond.isPending}
                onClick={() => {
                  editText("");
                  setResolving(false);
                }}
              >
                {t("common.cancel")}
              </Button>
            </div>
            {respond.isError && (
              <p role="alert">{t("resolution.unavailable")}</p>
            )}
          </>
        ) : (
          <>
            <p>{t("decision.pending")}</p>
            <Button
              size="sm"
              variant="outline"
              className="justify-self-start"
              onClick={() => setResolving(true)}
            >
              {t("decision.resolveRequest")}
            </Button>
          </>
        )
      ) : (
        <p>{t("decision.pending")}</p>
      )}
    </article>
  );
}
