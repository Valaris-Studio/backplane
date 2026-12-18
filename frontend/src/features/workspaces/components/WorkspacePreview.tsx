// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, ChevronRight, Layers } from "lucide-react";
import { ContextLink } from "@/components/shared/ContextLink";
import { Figure, Lamp, SectionHeading } from "@/components/signal";
import { Button, buttonVariants } from "@/components/ui/button";
import { useBoards } from "@/features/kanban/api/use-boards";
import { agentAttribution, privateFreshness, useCenter, useDecisionRefresh } from "@/features/resolution/api";
import { decisionLink, decisionRowBoard, resolutionCenterLink } from "@/features/resolution/decision-links";
import { formatWhen } from "@/lib/format";
import { resolutionKeys } from "@/lib/query-keys";
import type { Workspace } from "@/types/workspace";
import { parseApiTimestamp, workspaceActivityAt, workspaceHref } from "../lib/workspace-directory";

const summaryLink = "inline-flex min-h-[32px] items-center gap-[6px] text-small font-bold text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px]";
const summaryRow = "flex min-h-[48px] items-center justify-between gap-[14px] border-b border-border py-[12px] hover:bg-surface-1 focus-visible:ring-2 focus-visible:ring-ring";
const quiet = "py-[14px] text-body text-ink-2";

function LoadFailure({ retry }: { retry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className={quiet}>
      {t("homePanels.failed")}{" "}
      <Button variant="link" onClick={retry}>{t("workspaces.directory.retry")}</Button>
    </div>
  );
}

function PersonalQuestions({ owner, slug }: { owner: string; slug: string }) {
  const { t } = useTranslation();
  useDecisionRefresh(resolutionKeys.center(owner, slug, "active", "questions"));
  const query = useCenter(owner, slug, "active", "questions");
  if (query.isPending || (!query.isFetchedAfterMount && query.isFetching)) {
    return <p className={quiet}>{t("common.loading")}</p>;
  }
  const section = query.isSuccess && query.isFetchedAfterMount ? query.data.questions : undefined;
  if (!section || !("items" in section)) return <LoadFailure retry={() => void query.refetch()} />;
  const questions = section.items.flatMap(item => {
    const board = decisionRowBoard(item);
    return board === undefined || item.workspace !== slug || item.responder_id !== owner ||
      item.outcome || item.responded_at || item.board_frozen ? [] : [{ item, board }];
  });
  if (!questions.length) {
    return section.items.length || section.status !== "complete"
      ? <LoadFailure retry={() => void query.refetch()} />
      : <p className={quiet}>{t("homePanels.empty")}</p>;
  }
  return (
    <ul>
      {questions.slice(0, 4).map(({ item, board }) => (
        <li key={item.id}>
          <ContextLink to={decisionLink(slug, board, item.id)} className={summaryRow}>
            <div className="grid min-w-0 gap-[4px] [overflow-wrap:anywhere]">
              <p className="text-small text-ink-2">
                <Lamp kind="waiting" className="mr-[6px]" />
                {agentAttribution(item, owner, t) ?? item.sender_name}
                {item.sent_at && <> · {formatWhen(parseApiTimestamp(item.sent_at))}</>}
              </p>
              {item.source_title && <span className="text-row font-bold">{item.source_title}</span>}
              <p className="line-clamp-3 font-prose text-[18px]/[25px] text-ink-2">{item.question}</p>
            </div>
            <ChevronRight aria-hidden className="size-[16px] shrink-0 text-ink-2" />
          </ContextLink>
        </li>
      ))}
    </ul>
  );
}

function RecentBoards({ workspace }: { workspace: Workspace }) {
  const { t } = useTranslation();
  const query = useBoards(workspace.slug, { refreshInterval: privateFreshness.refetchInterval });
  const boards = query.isSuccess && query.isFetchedAfterMount ? query.data.filter(b => b.workspace_id === workspace.id) : [];
  const recent = boards.sort((a, b) =>
    (b.last_activity_at ?? b.updated_at).localeCompare(a.last_activity_at ?? a.updated_at),
  ).slice(0, 4);
  const base = workspaceHref(workspace.slug) + "/boards";
  return (
    <section>
      <SectionHeading as="h3" title={t("homePanels.recent")} actions={
        <ContextLink to={base} className={summaryLink}>{t("homePanels.allBoards")} <ArrowRight aria-hidden size={15} /></ContextLink>
      } />
      {query.isError ? <LoadFailure retry={() => void query.refetch()} />
        : !recent.length ? <p className={quiet}>{t(!query.isFetchedAfterMount ? "common.loading" : "homePanels.emptyBoards")}</p>
        : recent.map(board => (
          <ContextLink key={board.id} to={base + "/" + encodeURIComponent(board.id) + "/kanban"} className={summaryRow}>
            <span className="font-semibold [overflow-wrap:anywhere]">{board.name}</span>
            <span className="shrink-0 text-small text-ink-2">{formatWhen(parseApiTimestamp(board.last_activity_at ?? board.updated_at))}</span>
          </ContextLink>
        ))}
    </section>
  );
}

interface WorkspacePreviewProps {
  workspace: Workspace;
  owner: string | null;
  pending?: number;
  desktop: boolean;
  onBack: () => void;
}

export function WorkspacePreview({ workspace, owner, pending, desktop, onBack }: WorkspacePreviewProps) {
  const { t } = useTranslation();
  const labels = [
    [t("workspaces.directory.columns.boards"), workspace.board_count],
    [t("workspaces.directory.columns.cards"), workspace.card_count],
    ...(owner ? [[t("homePanels.pending"), pending]] : []),
  ] as const;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-[26px]">
      <div className="flex flex-wrap items-center justify-between gap-[10px]">
        <button className={summaryLink} onClick={onBack}>
          <ArrowLeft aria-hidden size={16} />
          {t(desktop ? "homePanels.back" : "homePanels.backMobile")}
        </button>
        <ContextLink to={workspaceHref(workspace.slug)} className={buttonVariants()}>
          {t("homePanels.enter")} <ArrowRight aria-hidden />
        </ContextLink>
      </div>
      <div className="flex items-center gap-[16px]">
        <div className="grid size-[56px] shrink-0 place-items-center rounded-sm bg-sidebar-background text-primary">
          <Layers aria-hidden size={26} />
        </div>
        <div className="min-w-0">
          <h2 className="font-display text-title font-semibold text-balance [overflow-wrap:anywhere]">{workspace.name}</h2>
          <p className="mt-[5px] text-small text-ink-2">{t("homePanels.last", { when: formatWhen(workspaceActivityAt(workspace)) })}</p>
        </div>
      </div>
      <dl className="flex divide-x divide-border border-y border-border py-[16px]">
        {labels.map(([label, value]) => (
          <div key={label} className="flex flex-1 flex-col-reverse gap-[4px] px-[12px] first:pl-0 last:pr-0">
            <dt className="text-small text-ink-2">{label}</dt>
            <dd><Figure className="text-[24px]">{value ?? "—"}</Figure></dd>
          </div>
        ))}
      </dl>
      {owner && (
        <section>
          <SectionHeading as="h3" title={t("homePanels.decisions")} actions={
            <ContextLink to={resolutionCenterLink(workspace.slug)} className={summaryLink}>
              {t("homePanels.all")} <ArrowRight aria-hidden size={15} />
            </ContextLink>
          } />
          <PersonalQuestions owner={owner} slug={workspace.slug} />
        </section>
      )}
      <RecentBoards workspace={workspace} />
    </div>
  );
}
