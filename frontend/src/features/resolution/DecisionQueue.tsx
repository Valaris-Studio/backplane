// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ContextLink } from "@/components/shared/ContextLink";
import { EmptyState } from "@/components/layout/EmptyState";
import { Row, RowList, SectionHeading } from "@/components/signal";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import { PageControls, PageStatus, useCenterPage } from "./CenterPage";
import {
  agentAttribution,
  decisionLink,
  decisionOrigin,
  type Decision,
  type QuestionSection,
} from "./api";
import { decisionRowBoard } from "./decision-links";
import { cn } from "@/lib/utils";
import { useAnswerSnapshot } from "./drafts";
import { DecisionStatus } from "./DecisionStatus";

const queues = {
  questions: { title: "resolution.questions", empty: "decision.empty", emptyBody: "resolution.emptyQuestionsBody" },
  sent_questions: {
    title: "resolution.sentQuestions",
    empty: "resolution.emptySent",
    emptyBody: "resolution.emptySentBody",
  },
  paused_questions: { title: "resolution.pausedQuestions", empty: "", emptyBody: "" },
  question_history: {
    title: "resolution.decisionHistory",
    empty: "resolution.emptyHistory",
    emptyBody: "resolution.emptyHistoryBody",
  },
} as const;

// The question is the row's one target; its ::after stretches over the whole row, and only
// the secondary link (the source) is lifted above it.
const QUESTION_LINK =
  "max-w-[68ch] justify-self-start font-prose text-[16.5px] leading-[25px] text-foreground whitespace-pre-wrap [overflow-wrap:anywhere] decoration-control underline-offset-4 hover:underline focus-visible:outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring";
const SECONDARY_LINK =
  "relative z-10 whitespace-nowrap rounded-sm pointer-coarse:inline-flex pointer-coarse:min-h-[44px] pointer-coarse:items-center underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:text-foreground hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function DecisionQueue({
  owner,
  workspace,
  section,
  workspaceNames,
  selection,
}: {
  selection?: { id: string; mobile: boolean; onSelect: () => void };
  owner: string;
  workspace: string;
  section: QuestionSection;
  workspaceNames: ReadonlyMap<string, string>;
}) {
  const { t } = useTranslation();
  const { page, error, loading, retry, retrying, ...paging } = useCenterPage(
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
  if (selection && rows?.length) {
    return (
      <div className="px-[16px] py-[16px]">
        <CompactQueue
          rows={rows}
          owner={owner}
          workspaceNames={workspaceNames}
          title={t(copy.title)}
          section={section}
          {...selection}
        />
        <PageControls {...paging} />
      </div>
    );
  }
  return (
    <section
      id={section}
      aria-labelledby={section + "-title"}
      className={cn("grid min-w-0 gap-[4px] scroll-mt-[80px]", selection && "p-[16px]")}
    >
      <SectionHeading id={section + "-title"} title={t(copy.title)} />
      {rows ? (
        rows.length ? (
          <RowList role="list">
            {rows.map((item) => (
              <QuestionSummary
                key={item.id}
                item={item}
                section={section}
                owner={owner}
                workspaceName={
                  workspaceNames.get(item.workspace) || item.workspace
                }
              />
            ))}
          </RowList>
        ) : (
          copy.empty && (
            <EmptyState headingLevel={3} title={t(copy.empty)} description={t(copy.emptyBody)} />
          )
        )
      ) : (
        <PageStatus
          loading={loading}
          error={error}
          unsupported={page?.status === "unsupported"}
          onRetry={retry}
          retrying={retrying}
        />
      )}
      <PageControls {...paging} />
    </section>
  );
}

function QuestionSummary({
  item,
  section,
  owner,
  workspaceName,
}: {
  item: Decision;
  section: QuestionSection;
  owner: string;
  workspaceName: string;
}) {
  const { t } = useTranslation();
  const [context] = useSearchParams();
  const board = decisionRowBoard(item);
  if (board === undefined) return null;
  const date = item.outcome ? item.responded_at : item.sent_at;
  const openSource = t(item.source_type === "card" ? "resolution.openCard" : "resolution.openNote");
  const facts: ReactNode[] = [
    <span key="who">
      {agentAttribution(item, owner, t) ??
        (item.sender_id === owner
          ? t("decision.toPerson", { name: item.responder_name })
          : t("decision.fromPerson", { name: item.sender_name }))}
    </span>,
    <span key="where">{workspaceName}</span>,
  ];
  if (date)
    facts.push(
      <time key="when" dateTime={date} title={formatExactDateTime(date)} className="relative z-10">
        <span aria-hidden="true">{formatWhen(date)}</span>
        <span className="sr-only">{formatExactDateTime(date)}</span>
      </time>,
    );
  facts.push(
    <Link
      key="source"
      to={decisionOrigin(item, board)}
      aria-label={
        item.source_title
          ? t("resolution.actionFor", { action: openSource, name: item.source_title })
          : undefined
      }
      className={SECONDARY_LINK}
    >
      {openSource}
    </Link>,
  );
  return (
    <Row>
      <div className="relative grid min-w-0 gap-[4px] py-[11px]">
        {item.source_title && (
          <p className="text-row font-semibold text-foreground [overflow-wrap:anywhere]">
            {item.source_title}
          </p>
        )}
        <ContextLink
          to={decisionLink(item.workspace, board, item.id, context, section)}
          className={QUESTION_LINK}
        >
          {item.question}
        </ContextLink>
        <div className="mt-[2px] flex flex-wrap items-center gap-x-[12px] gap-y-[3px] text-[12.5px] leading-[18px]">
          <DecisionStatus item={item} owner={owner} />
          <span className="text-ink-2 [overflow-wrap:anywhere]">
            {facts.map((fact, index) => (
              <Fragment key={index}>
                {index > 0 && <span aria-hidden="true"> · </span>}
                {fact}
              </Fragment>
            ))}
          </span>
        </div>
      </div>
    </Row>
  );
}

function revealSelectedQuestion(link: HTMLAnchorElement | null) {
  link?.scrollIntoView?.({ block: "nearest" });
}

function CompactQueue({ rows, id, mobile, owner, section, title, workspaceNames, onSelect }: {
  rows: Decision[];
  section: QuestionSection;
  id: string;
  mobile: boolean;
  owner: string;
  title: string;
  workspaceNames: ReadonlyMap<string, string>;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [context] = useSearchParams();
  const href = (row: Decision) => decisionLink(row.workspace, decisionRowBoard(row)!, row.id, context, section);
  if (mobile) {
    return (
      <select
        className="min-h-[44px] w-full rounded-sm border border-control bg-background px-[12px] text-body"
        aria-label={t("resolutionPanels.choose")}
        value={id}
        onChange={event => {
          const row = rows.find(item => item.id === event.target.value);
          if (row) navigate(href(row));
        }}
      >
        {!rows.some(row => row.id === id) && <option value={id}>{t("resolutionPanels.choose")}</option>}
        {rows.map(row => <option key={row.id} value={row.id}>{row.question}</option>)}
      </select>
    );
  }
  return (
    <>
      <SectionHeading title={title} />
      {rows.map(row => (
        <Link
          key={row.id}
          ref={row.id === id ? revealSelectedQuestion : undefined}
          aria-current={row.id === id ? "page" : undefined}
          to={href(row)}
          onClick={onSelect}
          className={cn(
            "grid min-h-[44px] gap-[4px] border-b border-border px-[10px] py-[12px] [overflow-wrap:anywhere] hover:bg-surface-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
            row.id === id && "scroll-my-[16px] bg-sidebar-background shadow-[inset_3px_0_var(--color-primary)]",
          )}
        >
          <span className="text-small text-ink-2">
            {agentAttribution(row, owner, t) ?? (owner === row.sender_id ? row.responder_name : row.sender_name)}
            {" · "}{workspaceNames.get(row.workspace)}
          </span>
          <span className="line-clamp-2 text-row font-semibold">{row.question}</span>
          <DraftMarker id={row.id} />
        </Link>
      ))}
    </>
  );
}

function DraftMarker({ id }: { id: string }) {
  const { t } = useTranslation();
  const hasDraft = useAnswerSnapshot(answers => answers.has(id));
  return hasDraft ? <span className="text-small text-ink-2">{t("resolutionPanels.draft")}</span> : null;
}
