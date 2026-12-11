// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api } from "@/lib/api";
import { resolutionKeys } from "@/lib/query-keys";
import { useDomainSync } from "@/hooks/useDomainSync";
import { Button } from "@/components/ui/button";
import { accessLost, useResolutionDrafts } from "./drafts";
import {
  decisionPath,
  privateFreshness,
  useBoardFreezeRefresh,
  useDecisionRequestOwner,
  type Decision,
} from "./api";

export function DecisionBadge() {
  const owner = useDecisionRequestOwner();
  const key = resolutionKeys.count(owner ?? "");
  useDomainSync("notification", key, { event: "notification.created" });
  useBoardFreezeRefresh(key);
  const count = useQuery({
    ...privateFreshness,
    queryKey: key,
    enabled: !!owner,
    queryFn: async ({ signal }) =>
      (
        await api.get<{ count: number }>(
          "/me/resolution-center/question-count",
          { signal },
        )
      ).data.count,
  });
  return owner && count.isSuccess && count.data > 0 ? (
    <span className="rounded-full bg-secondary px-2 text-xs">{count.data}</span>
  ) : null;
}

export function DecisionDetail({
  owner,
  workspace,
  board,
  id,
}: {
  owner: string;
  workspace: string;
  board: string;
  id: string;
}) {
  const { t } = useTranslation();
  const drafts = useResolutionDrafts();
  const detail = useQuery({
    ...privateFreshness,
    queryKey: resolutionKeys.decision(owner, workspace, board, id),
    queryFn: async ({ signal }) =>
      (
        await api.get<Decision>(
          decisionPath(workspace, board) + "/" + encodeURIComponent(id),
          { signal },
        )
      ).data,
  });
  useEffect(() => {
    if (accessLost(detail.error) || detail.data?.outcome)
      drafts.answers.delete(id);
  }, [detail.error, detail.data?.outcome, drafts, id]);
  return detail.isSuccess && detail.isFetchedAfterMount ? (
    <DecisionRow owner={owner} item={detail.data} />
  ) : (
    <p role="status">
      {t(detail.isPending ? "common.loading" : "resolution.unavailable")}
    </p>
  );
}

export function DecisionRow({
  owner,
  item,
}: {
  owner: string;
  item: Decision;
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
      const path = decisionPath(item.workspace, item.board_id) + "/" + item.id;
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
  const dest =
    "/" +
    encodeURIComponent(item.workspace) +
    "/boards/" +
    item.board_id +
    (item.source_type === "card" ? "/kanban?card=" : "/notes?note=") +
    item.source_id;
  return (
    <article className="grid gap-2 rounded-lg border p-3">
      <p className="whitespace-pre-wrap break-words font-medium">
        {item.question}
      </p>
      <p className="text-sm text-muted-foreground">
        {t("decision.fromTo", {
          from: item.sender_name,
          to: item.responder_name,
        })}{" "}
        ·{" "}
        <Link className="underline" to={dest}>
          {t("decision.openSource")}
        </Link>
      </p>
      {item.outcome === "resolved" ? (
        <>
          <p>{t("decision.resolvedBy", { name: item.sender_name })}</p>
          {item.resolution_note && (
            <p className="whitespace-pre-wrap break-words">
              {item.resolution_note}
            </p>
          )}
        </>
      ) : item.outcome ? (
        <p className="whitespace-pre-wrap break-words">
          {item.outcome === "declined" ? t("decision.declined") : item.answer}
        </p>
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
