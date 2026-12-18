// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Plug, Plus } from "lucide-react";
import { TotalsLine, type TotalsLineItem } from "@/components/signal";
import { EmptyState } from "@/components/layout/EmptyState";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { useAgentMetrics, useInFlightExecutions } from "@/features/agents/hooks/useAgentMetrics";
import { CreateChannelDialog } from "@/features/channels/components/CreateChannelDialog";
import { useDashboardSummary } from "@/features/dashboard/api/use-dashboard";
import { ActivityTrendPanel } from "@/features/dashboard/components/ActivityTrendPanel";
import { BoardStatsPanel } from "@/features/dashboard/components/BoardStatsPanel";
import { OnboardingChecklist } from "@/features/dashboard/components/OnboardingChecklist";
import { RecentActivity } from "@/features/dashboard/components/RecentActivity";
import { RunnersSection } from "@/features/dashboard/components/RunnersSection";
import { WelcomeModal } from "@/features/dashboard/components/WelcomeModal";
import { WorkspaceStatusSentence } from "@/features/dashboard/components/WorkspaceStatusSentence";
import { useBoards } from "@/features/kanban/api/use-boards";
import { CreateBoardDialog } from "@/features/kanban/components/CreateBoardDialog";
import {
  ConnectAgentCallout,
  useConnectAgentPrompt,
} from "@/features/mcp-onboarding/components/ConnectAgentCallout";
import { McpConnectionWizard } from "@/features/mcp-onboarding/McpConnectionWizard";
import { CreateNoteDialog } from "@/features/notes/components/CreateNoteDialog";
import { buildNoteLink } from "@/features/notes/utils/note-link";
import { AwaitingMyAnswer } from "@/features/resolution/components/AwaitingMyAnswer";
import { CompanionAnnouncement } from "@/features/sessions/components/CompanionAnnouncement";
import { WorkspaceOwnerSessions } from "@/features/sessions/components/WorkspaceOwnerSessions";
import { useWorkspace } from "@/features/workspaces/api/use-workspace";
import { cn } from "@/lib/utils";
import type { DashboardSummary } from "@/types/dashboard";

const AWAITING_LIMIT = 4;
const PAGE_HEADING_CLASSES =
  "font-display text-[24px] leading-[30px] font-semibold tracking-[-0.015em] text-balance text-foreground sm:text-title sm:leading-[34px]";

export function Dashboard() {
  const { slug = "" } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const summaryQuery = useDashboardSummary(slug);
  const summary = summaryQuery.data;
  const workspace = useWorkspace(slug);
  const boards = useBoards(slug);
  const { data: agents } = useAgentMetrics(slug);
  const { data: inflight } = useInFlightExecutions(slug);
  const connectAgent = useConnectAgentPrompt(slug);
  const workspaceName = workspace.data?.name ?? slug;

  const [boardDialogOpen, setBoardDialogOpen] = useState(false);
  const [noteDialogOpen, setNoteDialogOpen] = useState(false);
  const [channelDialogOpen, setChannelDialogOpen] = useState(false);
  const [mcpWizardOpen, setMcpWizardOpen] = useState(false);
  const boardsTableRef = useRef<HTMLTableElement>(null);

  const lastActivityByBoard = useMemo(
    () => new Map((boards.data ?? []).map((board) => [board.id, board.last_activity_at] as const)),
    [boards.data],
  );
  const runningByBoard = useMemo(() => {
    const running = new Map<string, number>();
    for (const execution of inflight ?? []) {
      if (execution.board_id) running.set(execution.board_id, (running.get(execution.board_id) ?? 0) + 1);
    }
    return running;
  }, [inflight]);

  const openWizard = () => setMcpWizardOpen(true);
  const openBoardDialog = () => setBoardDialogOpen(true);
  // The overdue clause has no list of its own to link to: it takes focus to the boards
  // table, where each board with overdue cards says how many.
  const showOverdueBoards = () => boardsTableRef.current?.focus();

  if (summaryQuery.isLoading) return <DashboardSkeleton label={t("workspacePanel.loading")} />;

  if (!summary) {
    return (
      <div className="grid gap-y-[8px]">
        <h1 className={PAGE_HEADING_CLASSES}>{workspaceName}</h1>
        <EmptyState
          variant="error"
          title={t("workspacePanel.loadError")}
          description={t("workspacePanel.loadErrorBody")}
          onRetry={() => void summaryQuery.refetch()}
          retrying={summaryQuery.isFetching}
          secondaryAction={
            <Link to="/" className={buttonVariants({ variant: "ghost" })}>
              {t("workspacePanel.backToWorkspaces")}
            </Link>
          }
        />
      </div>
    );
  }

  const workspaceIsEmpty =
    summary.board_count === 0 && summary.card_count === 0 && summary.note_count === 0 && summary.channel_count === 0;
  // In use: at least one board holds a card. Until then the setup guide stays whole.
  const workspaceInUse = summary.card_count > 0;
  // One entry at a time: while the callout shows it is the way in; after that the
  // head's quiet action is, and the setup line names the agent only while it is missing.
  const headOffersAgent = connectAgent.connection !== "loading" && !connectAgent.calloutShowing;
  const setupLineListsAgent = connectAgent.connection === "not-connected" && !connectAgent.calloutShowing;
  const panelActions = {
    offersAgent: headOffersAgent,
    onConnectAgent: openWizard,
    onAddChannel: () => setChannelDialogOpen(true),
    onNewNote: () => setNoteDialogOpen(true),
    onNewBoard: openBoardDialog,
  };

  return (
    // Under 768px comp 06's rhythm: 26px between the page's blocks.
    <div className="grid gap-y-[26px] md:gap-y-[32px]">
      <WelcomeModal slug={slug} boardCount={summary.board_count} />

      {/* Tab follows what is on screen at both widths (accessibility review F20), with no
          CSS order. From 768px the actions sit on the title's row, right after the title;
          under 768px comp 06 reads the state first and the actions after it. The actions
          are rendered in both places and displayed at one width each, so the hidden copy
          is out of the Tab order and the accessibility tree; both share the handlers. */}
      <header className="grid gap-y-[14px] md:grid-cols-[minmax(0,1fr)_auto] md:gap-x-[16px]">
        <h1 className={cn(PAGE_HEADING_CLASSES, "md:col-start-1 md:row-start-1 md:self-end")}>{workspaceName}</h1>
        <PanelActions layout="wide" {...panelActions} />
        <TotalsLine className="md:-mt-[8px] md:col-span-full" items={totalsOf(summary, slug, t)} />
        <WorkspaceStatusSentence
          slug={slug}
          overdueCount={overdueTotal(summary)}
          onShowOverdue={showOverdueBoards}
          // Narrow screens read the sentence as rows (comp 06), each clause a 46px target.
          className="max-sm:[&_li]:border-b max-sm:[&_li]:border-border max-sm:[&_li>*]:min-h-[46px] max-sm:[&_li>*]:w-full max-sm:[&_ul]:flex-col max-sm:[&_ul]:items-stretch max-sm:[&_ul]:gap-0 md:col-span-full"
        />
        <PanelActions layout="narrow" {...panelActions} />
        {/* On a phone the setup and connect lines are one line each, set close as a pair. */}
        <div className="grid gap-y-[4px] empty:hidden md:col-span-full md:gap-y-[12px]">
          <OnboardingChecklist
            slug={slug}
            compact={workspaceInUse}
            onConnectAgent={setupLineListsAgent ? openWizard : undefined}
          />
          {/* Mounted for empty workspaces too: a brand-new owner needs the connection
              most. It hides itself once an agent is connected or it is dismissed. */}
          <ConnectAgentCallout slug={slug} onConnect={openWizard} />
          <CompanionAnnouncement boardCount={summary.board_count} />
        </div>
      </header>

      {workspaceIsEmpty ? (
        <>
          <WorkspaceOwnerSessions slug={slug} />
          <EmptyState
            title={t("dashboard.emptyTitle", { slug: workspaceName })}
            description={t("dashboard.emptyDescription")}
            action={
              <Button onClick={openBoardDialog}>
                <Plus aria-hidden="true" />
                {t("dashboard.createFirstBoard")}
              </Button>
            }
          />
        </>
      ) : (
        /* Left column: boards, runners, trend. Right column: what waits on the person,
           what happened, own sessions. The flexible last row absorbs a tall right
           column, so no gaps open between the left sections; the trend, a direct
           child, can take a full-width row of its own when expanded. */
        <div className="grid items-start gap-x-[48px] gap-y-[40px] xl:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)] xl:grid-rows-[auto_auto_1fr]">
          <BoardStatsPanel
            slug={slug}
            boardStats={summary.board_stats}
            boardCount={summary.board_count}
            lastActivityByBoard={lastActivityByBoard}
            runningByBoard={runningByBoard}
            onCreateBoard={openBoardDialog}
            tableRef={boardsTableRef}
            className="xl:col-start-1"
          />
          <div className="grid min-w-0 content-start gap-y-[40px] xl:col-start-2 xl:row-span-3 xl:row-start-1">
            <AwaitingMyAnswer workspace={slug} limit={AWAITING_LIMIT} />
            <RecentActivity slug={slug} activities={summary.recent_activity} />
            <WorkspaceOwnerSessions slug={slug} />
          </div>
          <RunnersSection
            slug={slug}
            agents={agents}
            inflight={inflight}
            className="xl:col-start-1"
          />
          <ActivityTrendPanel slug={slug} />
        </div>
      )}

      <CreateBoardDialog slug={slug} open={boardDialogOpen} onOpenChange={setBoardDialogOpen} />
      <CreateNoteDialog
        slug={slug}
        open={noteDialogOpen}
        onOpenChange={setNoteDialogOpen}
        onContinue={(saved) => navigate(buildNoteLink({ slug, noteId: saved.id }))}
      />
      <CreateChannelDialog slug={slug} open={channelDialogOpen} onOpenChange={setChannelDialogOpen} />
      <McpConnectionWizard open={mcpWizardOpen} onOpenChange={setMcpWizardOpen} />
    </div>
  );
}

interface PanelActionsProps {
  // "wide" shows from 768px on the title's row; "narrow" shows below 768px after the sentence.
  layout: "wide" | "narrow";
  offersAgent: boolean;
  onConnectAgent: () => void;
  onAddChannel: () => void;
  onNewNote: () => void;
  onNewBoard: () => void;
}

// The four quick actions of the old tiles, one click each. Connecting an MCP agent is not
// a runner task, so its permanent entry lives here. Each layout lists its buttons in the
// order it shows them: the wide row reads quiet to primary, the phone shows the comp's
// main pair first and the quiet actions under it.
function PanelActions({ layout, offersAgent, onConnectAgent, onAddChannel, onNewNote, onNewBoard }: PanelActionsProps) {
  const { t } = useTranslation();
  const narrow = layout === "narrow";
  const quietHeight = narrow ? "h-[44px]" : "h-[36px]";
  const mainHeight = narrow ? "h-[48px]" : "h-[36px]";
  const quiet = [
    offersAgent && (
      <Button key="agent" variant="ghost" onClick={onConnectAgent} className={quietHeight}>
        <Plug aria-hidden="true" />
        {t("mcpOnboarding.launchTileTitle")}
      </Button>
    ),
    <Button key="channel" variant="ghost" onClick={onAddChannel} className={quietHeight}>
      <Plus aria-hidden="true" />
      {t("dashboard.addChannel")}
    </Button>,
  ];
  const main = [
    <Button key="note" variant="outline" onClick={onNewNote} className={mainHeight}>
      <Plus aria-hidden="true" />
      {t("dashboard.newNote")}
    </Button>,
    <Button key="board" onClick={onNewBoard} className={mainHeight}>
      <Plus aria-hidden="true" />
      {t("dashboard.newBoard")}
    </Button>,
  ];

  return narrow ? (
    <div data-testid="panel-actions-narrow" className="grid grid-cols-2 gap-[10px] md:hidden">
      {main}
      {quiet}
    </div>
  ) : (
    <div
      data-testid="panel-actions"
      className="hidden md:col-start-2 md:row-start-1 md:flex md:items-center md:gap-[8px] md:self-end"
    >
      {quiet}
      {main}
    </div>
  );
}

function overdueTotal(summary: DashboardSummary): number {
  return (summary.board_stats ?? []).reduce((sum, board) => sum + board.overdue_count, 0);
}

// The figures the four counter tiles used to show, each linking where its tile linked.
function totalsOf(summary: DashboardSummary, slug: string, t: TFunction): TotalsLineItem[] {
  return [
    { key: "boards", value: summary.board_count, label: t("workspacePanel.totals.boards", { count: summary.board_count }), to: `/${slug}/boards` },
    { key: "cards", value: summary.card_count, label: t("workspacePanel.totals.cards", { count: summary.card_count }), to: `/${slug}/boards` },
    { key: "notes", value: summary.note_count, label: t("workspacePanel.totals.notes", { count: summary.note_count }), to: `/${slug}/notes` },
    { key: "channels", value: summary.channel_count, label: t("workspacePanel.totals.channels", { count: summary.channel_count }), to: `/${slug}/channels` },
  ];
}

// The shapes of the head, the board rows and the right column's items; after two
// seconds a sentence says the panel is loading (ENCARGO section 28).
function DashboardSkeleton({ label }: { label: string }) {
  return (
    <SkeletonRegion label={label}>
      <DashboardSkeletonShapes />
    </SkeletonRegion>
  );
}

function DashboardSkeletonShapes() {
  return (
    <div data-testid="dashboard-skeleton" className="grid gap-y-[32px]">
      <div className="grid gap-y-[12px]">
        <Skeleton className="h-[30px] w-[260px] max-w-full" />
        <Skeleton className="h-[16px] w-[340px] max-w-full" />
        <Skeleton className="h-[20px] w-[520px] max-w-full" />
      </div>
      <div className="grid items-start gap-x-[48px] gap-y-[40px] xl:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)]">
        <div className="grid">
          <Skeleton className="mb-[10px] h-[22px] w-[120px]" />
          {Array.from({ length: 5 }, (_, row) => (
            <div key={row} className="flex min-h-[44px] items-center gap-[14px] border-b border-border py-[6px]">
              <Skeleton className="h-[14px] w-1/3" />
              <Skeleton className="h-[8px] w-[88px]" />
              <Skeleton className="ml-auto h-[12px] w-[64px]" />
            </div>
          ))}
        </div>
        <div className="grid">
          <Skeleton className="mb-[10px] h-[22px] w-[150px]" />
          {Array.from({ length: 3 }, (_, row) => (
            <div key={row} className="grid gap-[8px] border-b border-border py-[12px]">
              <Skeleton className="h-[14px] w-2/3" />
              <Skeleton className="h-[16px] w-11/12" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
