// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { formatDate } from "@/lib/format";
import { PageControls, PageStatus, useCenterPage } from "./CenterPage";
import {
  agentAttribution,
  decisionLink,
  decisionOrigin,
  outcomeAttribution,
  type Decision,
  type QuestionSection,
} from "./api";
import { decisionRowBoard } from "./decision-links";

const queues = {
  questions: { title: "resolution.questions", empty: "decision.empty" },
  sent_questions: {
    title: "resolution.sentQuestions",
    empty: "resolution.emptySent",
  },
  paused_questions: { title: "resolution.pausedQuestions", empty: "" },
  question_history: {
    title: "resolution.decisionHistory",
    empty: "resolution.emptyHistory",
  },
} as const;

export function DecisionQueue({
  owner,
  workspace,
  section,
  workspaceNames,
}: {
  owner: string;
  workspace: string;
  section: QuestionSection;
  workspaceNames: ReadonlyMap<string, string>;
}) {
  const { t } = useTranslation();
  const { page, error, loading, ...paging } = useCenterPage(
    owner,
    workspace,
    section,
  );
  const rows =
    page &&
    "items" in page &&
    page.items.every((row) => decisionRowBoard(row) !== undefined)
      ? page.items.filter((row) => workspaceNames.has(row.workspace))
      : undefined;
  if (
    section === "paused_questions" &&
    !paging.cursor &&
    rows?.length === 0 &&
    page?.status === "complete"
  )
    return null;
  const copy = queues[section];
  return (
    <section
      id={section}
      aria-labelledby={section + "-title"}
      className="space-y-3 scroll-mt-4"
    >
      <h2
        id={section + "-title"}
        tabIndex={-1}
        className="text-xl font-semibold"
      >
        {t(copy.title)}
      </h2>
      {rows ? (
        rows.length ? (
          <ul className="divide-y divide-border border-y border-border">
            {rows.map((item) => (
              <QuestionSummary
                key={item.id}
                item={item}
                owner={owner}
                workspaceName={
                  workspaceNames.get(item.workspace) || item.workspace
                }
              />
            ))}
          </ul>
        ) : (
          copy.empty && (
            <p className="text-sm text-muted-foreground">{t(copy.empty)}</p>
          )
        )
      ) : (
        <PageStatus
          loading={loading}
          error={error}
          unsupported={page?.status === "unsupported"}
        />
      )}
      <PageControls {...paging} />
    </section>
  );
}

function QuestionSummary({
  item,
  owner,
  workspaceName,
}: {
  item: Decision;
  owner: string;
  workspaceName: string;
}) {
  const { t } = useTranslation();
  const [context] = useSearchParams();
  const board = decisionRowBoard(item);
  if (board === undefined) return null;
  const date = item.outcome ? item.responded_at : item.sent_at;
  return (
    <li className="grid min-w-0 gap-1.5 py-3.5">
      <Link
        to={decisionLink(item.workspace, board, item.id, context)}
        className="group flex min-w-0 items-start justify-between gap-3 rounded-sm font-semibold hover:text-primary focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {item.question}
        </span>
        <ChevronRight
          aria-hidden
          className="mt-0.5 size-4 shrink-0 text-muted-foreground group-hover:text-primary"
        />
      </Link>
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">
        <span>
          {agentAttribution(item, owner, t) ??
            (item.sender_id === owner
              ? t("decision.toPerson", { name: item.responder_name })
              : t("decision.fromPerson", { name: item.sender_name }))}
        </span>
        <span aria-hidden>·</span>
        <Link
          to={decisionOrigin(item, board)}
          className="text-primary underline-offset-4 hover:underline"
        >
          {item.source_title || t("decision.openSource")}
        </Link>
        <span aria-hidden>·</span>
        <span>{workspaceName}</span>
        {date && (
          <time dateTime={date}>
            {formatDate(date, { dateStyle: "medium" })}
          </time>
        )}
      </p>
      {item.outcome ? (
        <p className="text-sm">{outcomeAttribution(item, t)}</p>
      ) : (
        item.board_frozen && (
          <p className="text-sm text-muted-foreground">
            {t("decision.frozen")}
          </p>
        )
      )}
    </li>
  );
}
