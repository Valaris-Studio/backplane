// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useIsMutating, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { resolutionKeys } from "@/lib/query-keys";
import { Lamp, playPlaneArrival, Prose, ReadingPage } from "@/components/signal";
import { PanelLayout, type Panels } from "@/components/layout/PanelLayout";
import { DecisionQueue } from "./DecisionQueue";
import { DecisionReference, useDecisionReference } from "./DecisionReference";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { decisionRowBoard } from "./decision-links";
import { PageStatus } from "./CenterPage";
import { DecisionStatus } from "./DecisionStatus";
import { accessLost, useAnswerSnapshot, useResolutionDrafts } from "./drafts";
import {
  agentAttribution,
  decisionPath,
  decisionOrigin,
  privateFreshness,
  type Decision,
  type QuestionSection,
} from "./api";

const SOURCE_LINK =
  "rounded-sm underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:text-foreground hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
// A reply is prose a person writes, so it is written in the reading voice it will be read in.
const WRITING_FIELD = "min-h-[112px] bg-background font-prose text-prose font-normal";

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
      drafts.setAnswer(id, undefined);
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

export function DecisionDetail({
  panels,
  scope,
  history,
  fromSent,
  workspaceId,
  workspaceNames,
  ...location
}: DecisionLocation & {
  panels: Panels;
  scope: string;
  history: boolean;
  fromSent: boolean;
  workspaceId: string;
  workspaceNames: ReadonlyMap<string, string>;
}) {
  const detail = useDecisionDetail(location);
  const item = detail.isSuccess && detail.isFetchedAfterMount ? detail.data : undefined;
  const source = useDecisionReference(location.owner, workspaceId, location.board, item);
  const drafts = useResolutionDrafts();
  const denied = source.data === null;
  useEffect(() => {
    if (denied) drafts.setAnswer(location.id, undefined);
  }, [denied, drafts, location.id]);

  // Only the section is retained while the next private detail loads. The
  // queue keeps its own authorization and its focused row through the change.
  const [previousSection, rememberSection] = useState<QuestionSection>();
  let section = previousSection;
  if (item) {
    if (history && item.outcome) section = "question_history";
    else if (item.sender_id === location.owner && (fromSent || item.responder_id !== location.owner))
      section = "sent_questions";
    else section = item.board_frozen && !item.outcome ? "paused_questions" : "questions";
  }
  useEffect(() => { rememberSection(section); }, [section]);
  if (!section || detail.isError || denied) {
    return (
      <div className="p-[24px]">
        <PageStatus
          headingLevel={2}
          loading={detail.isPending}
          denied={denied}
          error={detail.error}
          onRetry={() => void detail.refetch()}
          retrying={detail.isFetching}
        />
      </div>
    );
  }
  const reference = item && <DecisionReference item={item} board={location.board} panels={panels} source={source} />;
  return (
    <PanelLayout panels={panels}>
      {[
        <DecisionQueue
          key={JSON.stringify([scope, section])}
          owner={location.owner}
          workspace={scope}
          section={section}
          workspaceNames={workspaceNames}
          selection={{ id: location.id, mobile: !panels.isDesktop, onSelect: () => panels.reveal(1) }}
        />,
        item ? (
          <div className="min-h-full bg-paper">
            <AuthorizedDecision
              key={item.id}
              owner={location.owner}
              item={item}
              board={location.board}
              inlineReference={!panels.isDesktop ? reference : null}
            />
          </div>
        ) : <PageStatus loading />,
        panels.isDesktop ? reference : null,
      ]}
    </PanelLayout>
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
  if (board === undefined) return <PageStatus headingLevel={2} loading={false} />;
  return <AuthorizedDecision owner={owner} item={item} board={board} />;
}

function AuthorizedDecision({
  owner,
  item,
  board,
  inlineReference,
}: {
  owner: string;
  item: Decision;
  board: string | null;
  inlineReference?: ReactNode;
}) {
  const { t } = useTranslation();
  const drafts = useResolutionDrafts();
  const requester = owner === item.sender_id;
  const statusRef = useRef<HTMLDivElement>(null);
  // The person's own answer earns the plane, but it lands only once the refetched status says the
  // new outcome; an outcome that arrives without an answer from here never flies.
  const arrivalAwaited = useRef(false);
  useEffect(() => {
    if (!arrivalAwaited.current || !item.outcome) return;
    arrivalAwaited.current = false;
    if (statusRef.current) playPlaneArrival(statusRef.current);
  }, [item.outcome]);
  const draft = useAnswerSnapshot(answers => answers.get(item.id));
  const hasDrafts = useAnswerSnapshot(answers => answers.size > 0);
  const [resolving, setResolving] = useState(() => !!draft?.requesterNote);
  const text = draft?.text ?? "";
  function editText(value: string) {
    drafts.setAnswer(item.id, value ? {
      workspace: item.workspace,
      board,
      text: value,
      requesterNote: requester,
    } : undefined);
  }
  const client = useQueryClient();
  // Selecting another row unmounts this editor while its POST can still be pending.
  const mutationKey = resolutionKeys.decision(owner, item.workspace, board, item.id);
  const pending = useIsMutating({ mutationKey, exact: true }) > 0;
  const respond = useMutation({
    mutationKey,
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
      arrivalAwaited.current = true;
    },
    onError: (error) => {
      if (accessLost(error)) editText("");
    },
    onSettled: () =>
      client.invalidateQueries({ queryKey: resolutionKeys.owner(owner) }),
  });
  function submit(outcome: "answered" | "declined" | "resolved") {
    if (!client.isMutating({ mutationKey, exact: true })) respond.mutate(outcome);
  }
  const closingText =
    item.outcome === "resolved" ? item.resolution_note : item.answer;
  return (
    <ReadingPage className={inlineReference === undefined ? "justify-start" : "[&>article]:rounded-none [&>article]:shadow-none"}>
      <p className="text-small text-ink-2 [overflow-wrap:anywhere]">
        {agentAttribution(item, owner, t) ??
          t("decision.fromTo", {
            from: item.sender_name,
            to: item.responder_name,
          })}{" "}
        ·{" "}
        <Link
          className={SOURCE_LINK}
          to={decisionOrigin(item, board)}
          target={hasDrafts ? "_blank" : undefined}
          rel="noreferrer"
          title={hasDrafts ? t("resolutionPanels.original") : undefined}
        >
          {item.source_title || t("decision.openSource")}
        </Link>
      </p>
      <Prose className="mt-4">
        <p aria-live="polite" className="whitespace-pre-wrap [overflow-wrap:anywhere]">
          {item.question}
        </p>
      </Prose>
      <div ref={statusRef} className="mt-[16px] text-small">
        <DecisionStatus item={item} owner={owner} />
      </div>
      {inlineReference}
      {item.outcome ? (
        closingText && (
          <Prose className="mt-3 border-l border-control pl-[18px] text-ink-2">
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
              {closingText}
            </p>
          </Prose>
        )
      ) : item.board_frozen ? null : owner === item.responder_id ? (
        <div className="mt-5 grid gap-3 border-t border-paper-rule pt-5">
          <label className="grid gap-[6px] text-small font-semibold text-ink-2">
            {t("decision.yourAnswer")}
            <Textarea
              className={WRITING_FIELD}
              maxLength={10000}
              value={text}
              disabled={pending}
              onChange={(e) => editText(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!text.trim() || pending}
              onClick={() => submit("answered")}
            >
              {t("decision.answer")}
            </Button>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => submit("declined")}
            >
              {t("decision.decline")}
            </Button>
          </div>
          {respond.isError && <RespondFailure />}
        </div>
      ) : requester && item.can_resolve ? (
        resolving ? (
          <div className="mt-5 grid gap-3 border-t border-paper-rule pt-5">
            <label className="grid gap-[6px] text-small font-semibold text-ink-2">
              {t("decision.resolutionNote")}
              <Textarea
                className={WRITING_FIELD}
                maxLength={10000}
                value={text}
                disabled={pending}
                onChange={(e) => editText(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={pending}
                onClick={() => submit("resolved")}
              >
                {t("decision.markResolved")}
              </Button>
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => {
                  editText("");
                  setResolving(false);
                }}
              >
                {t("common.cancel")}
              </Button>
            </div>
            {respond.isError && <RespondFailure />}
          </div>
        ) : (
          <Button
            variant="outline"
            className="mt-4 justify-self-start"
            disabled={pending}
            onClick={() => setResolving(true)}
          >
            {t("decision.resolveRequest")}
          </Button>
        )
      ) : null}
    </ReadingPage>
  );
}

function RespondFailure() {
  const { t } = useTranslation();
  return (
    <p role="alert" className="flex items-center gap-[8px] text-body text-failure">
      <Lamp kind="failure" />
      {t("resolution.unavailable")}
    </p>
  );
}
