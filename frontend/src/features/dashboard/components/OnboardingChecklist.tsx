// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  FileText,
  GitBranch,
  Kanban,
  MessageSquare,
  Minus,
  StickyNote,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { Figure, Lamp } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { formatList } from "@/lib/format";
import { cn } from "@/lib/utils";
import { dashboardKeys } from "@/lib/query-keys";
import { useBoards, useCreateBoard } from "@/features/kanban/api/use-boards";
import { useCreateCard } from "@/features/kanban/api/use-cards";
import {
  useDefinition,
  useUpsertDefinition,
} from "@/features/definitions/api/use-definitions";
import { useAddMember, useMembers } from "@/features/members/api/use-members";
import { useCreateChannel } from "@/features/channels/api/use-channels";
import {
  useCreateGitRepo,
  useGitRepos,
} from "@/features/git/api/use-git-repos";
import { useCreateNote } from "@/features/notes/api/use-notes";
import { useResources } from "@/features/resources/api/use-resources";
import type { BoardDetail } from "@/types/kanban";
import type { DefinitionContent } from "@/types/definition";
import type { WorkspaceRole } from "@/types/member";
import type { GitProvider } from "@/types/git";
import { useDashboardSummary } from "../api/use-dashboard";
import { DISMISS_TOUCH_TARGET, INLINE_LINK, INLINE_TOUCH_TARGET, TOUCH_TARGET } from "../utils/link-styles";
import { OnboardingStepIllustration } from "./OnboardingStepIllustration";
import { OnboardingStepList } from "./OnboardingStepList";
import {
  CHECKLIST_COLLAPSE_EVENT,
  checklistCollapsedKey,
  checklistDismissedKey,
  readFlag,
  readSkippedSteps,
  writeFlag,
  writeSkippedSteps,
} from "../utils/onboarding-storage";

type StepId = "board" | "context" | "notes" | "members" | "channels" | "repos";
type StepState = "empty" | "done" | "skipped";

// `introKey` + `bulletKeys` are the modal's didactic layer: the row's short
// label says WHICH area this is, the hint says WHAT the step is, and
// these say why it's worth doing and what it unlocks. Bullet count varies by
// step — foundational areas earn a third.
const STEP_ORDER: {
  id: StepId;
  icon: LucideIcon;
  labelKey: string;
  titleKey: string;
  hintKey: string;
  introKey: string;
  bulletKeys: string[];
  optional?: boolean;
}[] = [
  {
    id: "board",
    icon: Kanban,
    labelKey: "onboarding.checklist.stepBoardLabel",
    titleKey: "onboarding.checklist.stepBoardTitle",
    hintKey: "onboarding.checklist.stepBoardHint",
    introKey: "onboarding.checklist.stepBoardIntro",
    bulletKeys: [
      "onboarding.checklist.stepBoardBullet1",
      "onboarding.checklist.stepBoardBullet2",
      "onboarding.checklist.stepBoardBullet3",
    ],
  },
  {
    id: "context",
    icon: FileText,
    labelKey: "onboarding.checklist.stepContextLabel",
    titleKey: "onboarding.checklist.stepContextTitle",
    hintKey: "onboarding.checklist.stepContextHint",
    introKey: "onboarding.checklist.stepContextIntro",
    bulletKeys: [
      "onboarding.checklist.stepContextBullet1",
      "onboarding.checklist.stepContextBullet2",
      "onboarding.checklist.stepContextBullet3",
    ],
  },
  {
    id: "notes",
    icon: StickyNote,
    labelKey: "onboarding.checklist.stepNotesLabel",
    titleKey: "onboarding.checklist.stepNotesTitle",
    hintKey: "onboarding.checklist.stepNotesHint",
    introKey: "onboarding.checklist.stepNotesIntro",
    bulletKeys: [
      "onboarding.checklist.stepNotesBullet1",
      "onboarding.checklist.stepNotesBullet2",
    ],
  },
  {
    id: "members",
    icon: Users,
    labelKey: "onboarding.checklist.stepMembersLabel",
    titleKey: "onboarding.checklist.stepMembersTitle",
    hintKey: "onboarding.checklist.stepMembersHint",
    introKey: "onboarding.checklist.stepMembersIntro",
    bulletKeys: [
      "onboarding.checklist.stepMembersBullet1",
      "onboarding.checklist.stepMembersBullet2",
    ],
  },
  {
    id: "channels",
    icon: MessageSquare,
    labelKey: "onboarding.checklist.stepChannelsLabel",
    titleKey: "onboarding.checklist.stepChannelsTitle",
    hintKey: "onboarding.checklist.stepChannelsHint",
    introKey: "onboarding.checklist.stepChannelsIntro",
    bulletKeys: [
      "onboarding.checklist.stepChannelsBullet1",
      "onboarding.checklist.stepChannelsBullet2",
    ],
  },
  {
    id: "repos",
    icon: GitBranch,
    labelKey: "onboarding.checklist.stepReposLabel",
    titleKey: "onboarding.checklist.stepReposTitle",
    hintKey: "onboarding.checklist.stepReposHint",
    introKey: "onboarding.checklist.stepReposIntro",
    bulletKeys: [
      "onboarding.checklist.stepReposBullet1",
      "onboarding.checklist.stepReposBullet2",
    ],
    optional: true,
  },
];

// "Context is set" means the definition exists AND carries at least one
// populated section — an empty structured shell is not real project context.
function hasDefinitionContent(content: DefinitionContent): boolean {
  return [
    content.objectives,
    content.exclusions,
    content.milestones,
    content.tech_stack,
    content.stakeholders,
    content.constraints,
    content.decisions,
    content.references,
    content.custom_fields,
  ].some((entries) => (entries?.length ?? 0) > 0);
}

interface OnboardingChecklistProps {
  slug: string;
  // A workspace already in use gets the guide as one line until asked for every step.
  compact?: boolean;
  onConnectAgent?: () => void;
}

export function OnboardingChecklist({
  slug,
  compact = false,
  onConnectAgent,
}: OnboardingChecklistProps) {
  const { t } = useTranslation();
  const [showAllSteps, setShowAllSteps] = useState(false);

  const [dismissed, setDismissed] = useState(() =>
    readFlag(checklistDismissedKey(slug)),
  );
  const [collapsed, setCollapsed] = useState(() =>
    readFlag(checklistCollapsedKey(slug)),
  );
  const [skippedSteps, setSkippedSteps] = useState<StepId[]>(
    () => readSkippedSteps(slug) as StepId[],
  );
  // Selection outlives `dialogOpen` so the modal keeps its content while it
  // animates out — clearing both at once would blank the body mid-close.
  const [selectedStepId, setSelectedStepId] = useState<StepId | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  // Board created through the inline mini-form this session — its seeded
  // columns feed the optional card inputs without a second fetch.
  const [sessionBoard, setSessionBoard] = useState<BoardDetail | null>(null);

  // Each workspace tracks its own flags — re-read when the slug changes so a
  // new org still shows the full guide.
  useEffect(() => {
    setDismissed(readFlag(checklistDismissedKey(slug)));
    setCollapsed(readFlag(checklistCollapsedKey(slug)));
    setSkippedSteps(readSkippedSteps(slug) as StepId[]);
    setSelectedStepId(null);
    setDialogOpen(false);
    setSessionBoard(null);
  }, [slug]);

  // The welcome modal's "explore on my own" CTA collapses an already-mounted
  // checklist through a same-document event — writing localStorage alone
  // would not reach this component until a remount.
  useEffect(() => {
    function handleCollapse(event: Event) {
      const detail = (event as CustomEvent<{ slug?: string }>).detail;
      if (detail?.slug === slug) setCollapsed(true);
    }
    window.addEventListener(CHECKLIST_COLLAPSE_EVENT, handleCollapse);
    return () =>
      window.removeEventListener(CHECKLIST_COLLAPSE_EVENT, handleCollapse);
  }, [slug]);

  // Every done-state derives from live workspace data — never a stored step
  // cursor. Actions taken outside the wizard stay honest via the hooks' own
  // domain-sync invalidation.
  const summaryQuery = useDashboardSummary(slug);
  const boardsQuery = useBoards(slug);
  const membersQuery = useMembers(slug);
  const resourcesQuery = useResources(slug);

  const summary = summaryQuery.data;
  const boards = boardsQuery.data ?? [];
  const firstBoard = boards[0] ?? sessionBoard ?? null;
  const firstBoardId = firstBoard?.id ?? "";

  const definitionQuery = useDefinition(slug, firstBoardId, {
    enabled: !!firstBoardId,
    // null/absent (create response, old backend) must keep fetching.
    configured: firstBoard?.has_definition ?? true,
  });
  const reposQuery = useGitRepos(slug, firstBoardId, {
    enabled: !!firstBoardId,
  });

  const doneByStep: Record<StepId, boolean> = {
    board:
      (summary?.board_count ?? 0) > 0 || boards.length > 0 || !!sessionBoard,
    context:
      definitionQuery.data != null &&
      hasDefinitionContent(definitionQuery.data.content),
    notes:
      (summary?.note_count ?? 0) > 0 || (resourcesQuery.data?.length ?? 0) > 0,
    members: (membersQuery.data?.length ?? 0) >= 2,
    channels: (summary?.channel_count ?? 0) > 0,
    repos: (reposQuery.data?.length ?? 0) > 0,
  };

  const stepState = (id: StepId): StepState =>
    doneByStep[id] ? "done" : skippedSteps.includes(id) ? "skipped" : "empty";

  const allDone = STEP_ORDER.every(
    ({ id }) => doneByStep[id] || skippedSteps.includes(id),
  );

  const resolvedCount = STEP_ORDER.filter(
    ({ id }) => stepState(id) !== "empty",
  ).length;
  // The list points at the first unresolved step so a returning user sees
  // where to continue without reading every row.
  const activeStepId =
    STEP_ORDER.find(({ id }) => stepState(id) === "empty")?.id ?? null;

  const selectedStep =
    STEP_ORDER.find(({ id }) => id === selectedStepId) ?? null;
  // The all-done CTA needs a board to link to, so a fully-skipped-around
  // checklist without one never claims "ready".
  const showAllDoneEligible = allDone && doneByStep.board;

  // Rows must mount with their true state (never a flash of "pending" for a
  // step that is done), so hold rendering until the first load settles. The
  // ref latches: later refetches or newly-enabled board-scoped queries must
  // not unmount the rows mid-session. isPending (not isLoading) for the
  // board-scoped pair so a workspace that already has a board waits for their
  // first resolution too.
  const boardScopedPending =
    !!firstBoardId && (definitionQuery.isPending || reposQuery.isPending);
  const settledRef = useRef(false);
  if (
    !summaryQuery.isLoading &&
    !boardsQuery.isLoading &&
    !membersQuery.isLoading &&
    !resourcesQuery.isLoading &&
    !boardScopedPending
  ) {
    settledRef.current = true;
  }

  // A step that lands done during the session is news: say the new count politely.
  // The state found at the first settled render is not announced.
  const doneStepIds = STEP_ORDER.filter(({ id }) => doneByStep[id])
    .map(({ id }) => id)
    .join(",");
  const knownDoneRef = useRef<string | null>(null);
  const [progressAnnouncement, setProgressAnnouncement] = useState("");
  // Another workspace starts from what it has, not from this one's count.
  useEffect(() => {
    knownDoneRef.current = null;
    setProgressAnnouncement("");
  }, [slug]);
  const settled = settledRef.current;
  useEffect(() => {
    if (!settled) return;
    const previous = knownDoneRef.current;
    knownDoneRef.current = doneStepIds;
    if (previous === null) return;
    const before = new Set(previous.split(","));
    if (doneStepIds.split(",").some((id) => id && !before.has(id))) {
      setProgressAnnouncement(
        t("onboarding.checklist.progressAnnouncement", { resolved: resolvedCount, total: STEP_ORDER.length }),
      );
    }
  }, [settled, doneStepIds, resolvedCount, t]);

  if (dismissed || !settledRef.current) return null;

  const progressRegion = (
    <p data-onboarding-progress-announcement aria-live="polite" className="sr-only">
      {progressAnnouncement}
    </p>
  );

  const showAllDone = showAllDoneEligible;

  function handleDismiss() {
    writeFlag(checklistDismissedKey(slug), true);
    setDismissed(true);
  }

  function handleExpandPanel() {
    writeFlag(checklistCollapsedKey(slug), false);
    setCollapsed(false);
  }

  // Pressing the open step's own action toggles it shut; any other row's
  // action switches the modal to that step.
  function openStep(id: StepId) {
    if (dialogOpen && selectedStepId === id) {
      setDialogOpen(false);
      return;
    }
    setSelectedStepId(id);
    setDialogOpen(true);
  }

  function closeStep() {
    setDialogOpen(false);
  }

  function skipStep(id: StepId) {
    setSkippedSteps((current) => {
      const next = current.includes(id) ? current : [...current, id];
      writeSkippedSteps(slug, next);
      return next;
    });
  }

  function revisitStep(id: StepId) {
    setSkippedSteps((current) => {
      const next = current.filter((step) => step !== id);
      writeSkippedSteps(slug, next);
      return next;
    });
  }

  const stepDialog = selectedStep && (
    <StepDialog
      id={selectedStep.id}
      icon={selectedStep.icon}
      title={t(selectedStep.titleKey)}
      intro={t(selectedStep.introKey)}
      bullets={selectedStep.bulletKeys.map((key) => t(key))}
      optionalLabel={
        selectedStep.optional
          ? t("onboarding.checklist.stepReposOptional")
          : undefined
      }
      state={stepState(selectedStep.id)}
      open={dialogOpen}
      onClose={closeStep}
      skipLabel={
        selectedStep.id === "members"
          ? t("onboarding.checklist.stepMembersSoloSkip")
          : t("onboarding.checklist.skip")
      }
      onSkip={() => {
        skipStep(selectedStep.id);
        closeStep();
      }}
      onRevisit={() => revisitStep(selectedStep.id)}
    >
      {selectedStep.id === "board" ? (
        sessionBoard ? (
          <BoardCardInputs slug={slug} board={sessionBoard} />
        ) : (
          <BoardMiniForm slug={slug} onCreated={setSessionBoard} />
        )
      ) : selectedStep.id === "context" ? (
        firstBoardId ? (
          <ContextMiniForm slug={slug} boardId={firstBoardId} />
        ) : (
          <NeedsBoardHint messageKey="onboarding.checklist.stepContextNeedsBoard" />
        )
      ) : selectedStep.id === "notes" ? (
        <NoteMiniForm slug={slug} />
      ) : selectedStep.id === "members" ? (
        <MembersMiniForm slug={slug} />
      ) : selectedStep.id === "channels" ? (
        <ChannelMiniForm slug={slug} />
      ) : firstBoardId ? (
        <RepoMiniForm slug={slug} boardId={firstBoardId} />
      ) : (
        <NeedsBoardHint messageKey="onboarding.checklist.stepReposNeedsBoard" />
      )}
    </StepDialog>
  );

  if (compact && !showAllSteps) {
    return (
      <>
        <SetupLine
          steps={STEP_ORDER.map(({ id }) => ({ id, state: stepState(id) }))}
          resolvedCount={resolvedCount}
          onOpenStep={openStep}
          onConnectAgent={onConnectAgent}
          onShowAllSteps={() => setShowAllSteps(true)}
          onDismiss={handleDismiss}
        />
        {progressRegion}
        {stepDialog}
      </>
    );
  }

  if (collapsed && !compact) {
    return (
      <div
        data-onboarding-checklist
        className="flex items-center justify-between gap-3 border-y border-border py-2"
      >
        <p className="font-display text-[15px] font-semibold text-foreground">
          {t("onboarding.checklist.title")}
        </p>
        <Button
          size="icon"
          variant="ghost"
          onClick={handleExpandPanel}
          aria-label={t("onboarding.checklist.expandAria")}
          className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
        >
          <ChevronDown className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  // Comp 01's section: a heading with its count in words, then the steps as ruled
  // rows. No tiles, fills, connectors, boxed counter or tag.
  return (
    <>
      <section data-onboarding-checklist className="grid gap-y-[8px]">
        <div className="flex flex-wrap items-baseline gap-x-[12px] gap-y-[4px] border-b border-border pb-[8px]">
          <h2 className="font-display text-section font-semibold tracking-[-0.005em] text-foreground">
            {showAllDone ? t("onboarding.checklist.allDoneTitle") : t("onboarding.checklist.title")}
          </h2>
          {!showAllDone && (
            <span data-onboarding-counter className="text-body text-ink-2">
              <Trans
                i18nKey="workspacePanel.setup.counter"
                values={{ resolved: resolvedCount, total: STEP_ORDER.length }}
                // Trans fills each figure with its number.
                components={{ figure: <Figure className="text-figure text-foreground">{null}</Figure> }}
              />
            </span>
          )}
          <div className="ml-auto flex items-center gap-x-[12px]">
            {compact && (
              <button
                type="button"
                onClick={() => setShowAllSteps(false)}
                className={cn(INLINE_LINK, TOUCH_TARGET, "text-body text-ink-2")}
              >
                {t("workspacePanel.setup.showOneLine")}
              </button>
            )}
            <button
              type="button"
              onClick={handleDismiss}
              aria-label={t("onboarding.checklist.dismissAria")}
              className={cn(
                "inline-grid size-[28px] place-items-center rounded-sm text-muted-foreground transition-colors duration-150 ease-out hover:bg-surface-1 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                DISMISS_TOUCH_TARGET,
              )}
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <p className="text-body text-ink-2">
          {showAllDone ? t("onboarding.checklist.allDoneHint") : t("onboarding.checklist.subtitle")}
        </p>
        {progressRegion}

        {showAllDone ? (
          <Link
            to={`/${slug}/boards/${firstBoard?.slug ?? firstBoardId}`}
            className={cn(INLINE_LINK, "justify-self-start text-body font-semibold text-foreground")}
          >
            {t("onboarding.checklist.allDoneAction")}
          </Link>
        ) : (
          <OnboardingStepList
            steps={STEP_ORDER.map(({ id, labelKey, hintKey, optional }) => ({
              id,
              label: t(labelKey),
              hint: t(hintKey),
              optionalLabel: optional ? t("onboarding.checklist.stepReposOptional") : undefined,
              state: stepState(id),
            }))}
            activeStepId={activeStepId}
            onOpen={openStep}
          />
        )}

        <p data-onboarding-footer className="text-small text-ink-2">
          {t("workspacePanel.setup.runnersLead")} {t("onboarding.checklist.footerText")}{" "}
          <Link
            to={`/${slug}/documentation/registering-a-runner`}
            className={cn(INLINE_LINK, INLINE_TOUCH_TARGET, "text-foreground")}
          >
            {t("onboarding.checklist.footerLinkLabel")}
          </Link>
        </p>
      </section>

      {stepDialog}
    </>
  );
}

interface StepDialogProps {
  id: StepId;
  icon: LucideIcon;
  title: string;
  intro: string;
  bullets: string[];
  optionalLabel?: string;
  state: StepState;
  open: boolean;
  onClose: () => void;
  skipLabel: string;
  onSkip: () => void;
  onRevisit: () => void;
  children: React.ReactNode;
}

// Teach, then ask: the modal explains why the step matters and draws what it
// produces before offering the mini-form. Skip/revisit live here, so each row
// keeps a single control. The shared DialogContent omits
// role="dialog" (see WelcomeModal) — set it here.
function StepDialog({
  id,
  icon: Icon,
  title,
  intro,
  bullets,
  optionalLabel,
  state,
  open,
  onClose,
  skipLabel,
  onSkip,
  onRevisit,
  children,
}: StepDialogProps) {
  const { t } = useTranslation();
  const done = state === "done";

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        role="dialog"
        aria-modal="true"
        data-onboarding-modal=""
        // Deliberately NOT data-onboarding-step/data-step-state: the list's
        // row is the single element carrying a step's identity and state, so
        // those selectors never match two nodes at once.
        data-onboarding-modal-step={id}
        className="max-w-lg"
      >
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div
              data-step-icon
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-cap)] bg-primary/10 text-primary"
            >
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <DialogTitle>{title}</DialogTitle>
              {optionalLabel && (
                <span className="mt-[2px] block text-fine font-medium text-muted-foreground">
                  {optionalLabel}
                </span>
              )}
            </div>
            {/* The modal opens over the row, so it names the state as well. */}
            <span
              className={cn(
                "flex shrink-0 items-center gap-1 text-xs font-medium",
                done && "text-[color:var(--color-success)]",
              )}
            >
              <StepStatusIcon state={state} />
              {done
                ? t("onboarding.checklist.done")
                : state === "skipped"
                  ? t("onboarding.checklist.skipped")
                  : null}
            </span>
          </div>
        </DialogHeader>

        <p
          data-step-intro
          className="text-body text-ink-2"
        >
          {intro}
        </p>

        <ul className="flex flex-col gap-2">
          {bullets.map((bullet) => (
            <li
              key={bullet}
              data-step-bullet
              className="flex items-start gap-[8px] text-body text-foreground"
            >
              <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
              <span>{bullet}</span>
            </li>
          ))}
        </ul>

        <OnboardingStepIllustration id={id} />

        <div className="border-t border-border/60 pt-4">
          <p
            data-step-form-heading
            className="text-fine font-semibold text-ink-2"
          >
            {t("onboarding.checklist.stepModalFormHeading")}
          </p>
          <div className="mt-3">{children}</div>
        </div>

        {/* A done step needs neither control: it offers no way back to
            "pending", exactly as the grid's card behaved. */}
        {!done && (
          <div className="flex justify-end border-t border-border/60 pt-3">
            <button
              type="button"
              onClick={state === "skipped" ? onRevisit : onSkip}
              className="text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              {state === "skipped"
                ? t("onboarding.checklist.revisit")
                : skipLabel}
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface SetupLineProps {
  steps: { id: StepId; state: StepState }[];
  resolvedCount: number;
  onOpenStep: (id: StepId) => void;
  onConnectAgent?: () => void;
  onShowAllSteps: () => void;
  onDismiss: () => void;
}

// The steps as a sentence ("a, b y c"), each one a control that opens its dialog.
function StepControls({
  ids,
  labelKeyPrefix,
  onOpenStep,
}: {
  ids: StepId[];
  labelKeyPrefix: string;
  onOpenStep: (id: StepId) => void;
}) {
  const { t, i18n } = useTranslation();
  const parts = new Intl.ListFormat(i18n.resolvedLanguage ?? i18n.language, {
    type: "conjunction",
  }).formatToParts(ids.map((id) => t(`${labelKeyPrefix}.${id}`)));
  let elementIndex = 0;
  return (
    <>
      {parts.map((part, index) => {
        if (part.type !== "element") return <span key={index}>{part.value}</span>;
        const id = ids[elementIndex++]!;
        return (
          <button
            key={index}
            type="button"
            onClick={() => onOpenStep(id)}
            className={cn(INLINE_LINK, INLINE_TOUCH_TARGET, "text-foreground")}
          >
            {part.value}
          </button>
        );
      })}
    </>
  );
}

function SetupLine({
  steps,
  resolvedCount,
  onOpenStep,
  onConnectAgent,
  onShowAllSteps,
  onDismiss,
}: SetupLineProps) {
  const { t } = useTranslation();
  const missing = steps.filter(({ state }) => state === "empty").map(({ id }) => id);
  // Skipped steps stay one click away, as their rows are: the same dialog offers to revisit.
  const skipped = steps.filter(({ state }) => state === "skipped").map(({ id }) => id);

  const summary = { resolved: resolvedCount, total: steps.length };
  const strong = { strong: <strong className="font-bold text-foreground" /> };

  // From 768px the whole sentence shows, each missing step a control. On a phone the line
  // is one line (the count, "See the steps" and its ×): what is missing stays in the
  // line's accessible text as words, and its controls are one tap away in the steps.
  // Each width's part is displayed at that width only, so the other is out of the Tab
  // order and the accessibility tree.
  return (
    <div
      data-onboarding-checklist
      data-testid="workspace-setup-line"
      className="flex flex-wrap items-center gap-x-[6px] gap-y-[4px] text-[13.5px] leading-6 text-ink-2"
    >
      <span data-width="phone" className="md:hidden">
        <Trans i18nKey="workspacePanel.setup.summaryShort" values={summary} components={strong} />
      </span>
      {missing.length > 0 && (
        <span data-width="phone" className="sr-only md:hidden">
          {t("workspacePanel.setup.missing")}{" "}
          {formatList(missing.map((id) => t(`workspacePanel.setup.steps.${id}`)))}
        </span>
      )}
      <span data-width="wide" className="hidden md:inline">
        <Trans i18nKey="workspacePanel.setup.summary" values={summary} components={strong} />
      </span>{" "}
      {missing.length > 0 && (
        <>
          <span data-width="wide" className="hidden md:inline">
            {t("workspacePanel.setup.missing")}{" "}
            <StepControls ids={missing} labelKeyPrefix="workspacePanel.setup.steps" onOpenStep={onOpenStep} />
          </span>{" "}
        </>
      )}
      {skipped.length > 0 && (
        <span data-width="wide" className="hidden md:contents">
          {missing.length > 0 && (
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
          )}{" "}
          <span>
            <StepControls ids={skipped} labelKeyPrefix="workspacePanel.setup.revisit" onOpenStep={onOpenStep} />
          </span>{" "}
        </span>
      )}
      {onConnectAgent && (
        <span data-width="wide" className="hidden md:contents">
          <span aria-hidden="true" className="text-muted-foreground">
            ·
          </span>{" "}
          <button
            type="button"
            onClick={onConnectAgent}
            className={cn(INLINE_LINK, INLINE_TOUCH_TARGET, "text-foreground")}
          >
            {t("mcpOnboarding.launchTileTitle")}
          </button>{" "}
        </span>
      )}
      <span aria-hidden="true" className="text-muted-foreground">
        ·
      </span>{" "}
      <button
        type="button"
        data-width="phone"
        onClick={onShowAllSteps}
        className={cn(INLINE_LINK, TOUCH_TARGET, "md:hidden")}
      >
        {t("workspacePanel.setup.showSteps")}
      </button>
      <button
        type="button"
        data-width="wide"
        onClick={onShowAllSteps}
        className={cn(INLINE_LINK, INLINE_TOUCH_TARGET, "hidden md:inline")}
      >
        {t("workspacePanel.setup.showAll")}
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t("onboarding.checklist.dismissAria")}
        className={cn(
          "ml-[4px] inline-grid size-[28px] place-items-center rounded-sm text-muted-foreground transition-colors duration-150 ease-out hover:bg-surface-1 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          DISMISS_TOUCH_TARGET,
        )}
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

function StepStatusIcon({ state }: { state: StepState }) {
  if (state === "done")
    return (
      <CheckCircle2
        data-step-status-icon
        className="h-5 w-5 shrink-0 text-[color:var(--color-success)]"
        aria-hidden
      />
    );
  if (state === "skipped")
    return (
      <Minus
        data-step-status-icon
        className="h-4 w-4 shrink-0 text-muted-foreground/70"
        aria-hidden
      />
    );
  return (
    <CircleDashed
      data-step-status-icon
      className="h-4 w-4 shrink-0 text-muted-foreground/70"
      aria-hidden
    />
  );
}

function BoardMiniForm({
  slug,
  onCreated,
}: {
  slug: string;
  onCreated: (board: BoardDetail) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const createBoard = useCreateBoard(slug);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || createBoard.isPending) return;
    try {
      // The backend auto-seeds the typed To Do/In Progress/Blocked/Done
      // columns and returns them inline — never create columns client-side.
      const board = await createBoard.mutateAsync({
        name: name.trim(),
        description: "",
      });
      // The step swaps to BoardCardInputs on success, so the transition is
      // this form's feedback — but clear the field so a remount never shows
      // the consumed name.
      setName("");
      onCreated(board);
    } catch {
      // Mutation error state is on the hook — rendered below, form stays open.
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            createBoard.reset();
          }}
          placeholder={t("onboarding.checklist.stepBoardNamePlaceholder")}
          className="sm:max-w-xs"
        />
        <Button
          type="submit"
          size="sm"
          disabled={!name.trim() || createBoard.isPending}
        >
          {t("onboarding.checklist.stepBoardCreateAction")}
        </Button>
      </div>
      {createBoard.isError && (
        <MiniFormError message={t("onboarding.checklist.stepBoardError")} />
      )}
    </form>
  );
}

const CARD_INPUT_SLOTS = 3;

function BoardCardInputs({
  slug,
  board,
}: {
  slug: string;
  board: BoardDetail;
}) {
  const { t } = useTranslation();
  const [titles, setTitles] = useState<string[]>(
    Array.from({ length: CARD_INPUT_SLOTS }, () => ""),
  );
  const [submitting, setSubmitting] = useState(false);
  const [failedCount, setFailedCount] = useState(0);
  const [createdCount, setCreatedCount] = useState(0);
  const createCard = useCreateCard(slug, board.id);
  const todoColumn = board.columns?.find(
    (column) => column.column_type === "backlog",
  );

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!todoColumn) return;
    const filledTitles = titles.map((title) => title.trim()).filter(Boolean);
    if (filledTitles.length === 0) return;

    setSubmitting(true);
    setFailedCount(0);
    // Await every create before deciding whether to collapse the row — the
    // caller must never believe cards exist that a failed request dropped.
    const results = await Promise.allSettled(
      filledTitles.map((title, index) =>
        createCard.mutateAsync({
          title,
          column_id: todoColumn.id,
          card_type: "task",
          priority: "medium",
          // First card 1024, then +1024 each — the board's fractional-index
          // convention for appends.
          position: 1024 * (index + 1),
        }),
      ),
    );
    setSubmitting(false);

    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed > 0) {
      setFailedCount(failed);
      return;
    }
    // Confirm in place rather than closing the modal out from under the user:
    // the slots reset so more cards can be added in the same sitting.
    setCreatedCount(results.length);
    setTitles(Array.from({ length: CARD_INPUT_SLOTS }, () => ""));
  }

  const hasAnyTitle = titles.some((title) => title.trim());

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <p className="text-xs font-medium text-foreground">
        {t("onboarding.checklist.stepBoardCardsPrompt")}
      </p>
      {titles.map((title, index) => (
        <Input
          key={index}
          value={title}
          onChange={(event) => {
            setTitles((current) =>
              current.map((existing, i) =>
                i === index ? event.target.value : existing,
              ),
            );
            setCreatedCount(0);
            setFailedCount(0);
          }}
          placeholder={t("onboarding.checklist.stepBoardCardPlaceholder")}
          className="sm:max-w-sm"
        />
      ))}
      <Button
        type="submit"
        size="sm"
        variant="outline"
        disabled={!hasAnyTitle || submitting}
      >
        {t("onboarding.checklist.stepBoardCardsAction")}
      </Button>
      {failedCount > 0 && (
        <MiniFormError
          message={t("onboarding.checklist.stepBoardCardsError", {
            count: failedCount,
          })}
        />
      )}
      {createdCount > 0 && (
        <MiniFormSuccess
          message={t("onboarding.checklist.stepBoardCardsSuccess", {
            count: createdCount,
          })}
        />
      )}
    </form>
  );
}

function NeedsBoardHint({ messageKey }: { messageKey: string }) {
  const { t } = useTranslation();
  return (
    <p className="text-xs leading-relaxed text-muted-foreground">
      {t(messageKey)}
    </p>
  );
}

// Inline error for the step mini-forms: the failure lamp and its word, on the soft failure fill.
function MiniFormError({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="flex items-center gap-[8px] rounded-sm bg-failure-soft px-[10px] py-[8px] text-body text-failure-soft-foreground"
    >
      <Lamp kind="failure" />
      {message}
    </p>
  );
}

// The success mirror of MiniFormError. role="status" (not "alert") so screen
// readers announce it politely.
function MiniFormSuccess({ message }: { message: string }) {
  return (
    <p
      role="status"
      data-mini-form-success
      className="flex items-center gap-[8px] rounded-sm bg-live-soft px-[10px] py-[8px] text-body text-live-soft-foreground"
    >
      <CheckCircle2 className="size-[14px] shrink-0" aria-hidden />
      {message}
    </p>
  );
}

function ContextMiniForm({ slug, boardId }: { slug: string; boardId: string }) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const upsertDefinition = useUpsertDefinition(slug, boardId);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!text.trim() || upsertDefinition.isPending) return;
    // The definition is structured — a free-text intro maps most honestly to
    // a single unprioritized objective, which search and agents both read.
    upsertDefinition.mutate({
      content: { objectives: [{ text: text.trim(), priority: null }] },
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      {/* Unlike the create-forms, this one KEEPS its text on success: the
          definition is an upsert, so what's in the box is the saved value,
          not a consumed input. */}
      <Textarea
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          upsertDefinition.reset();
        }}
        placeholder={t("onboarding.checklist.stepContextPlaceholder")}
        className="sm:max-w-md"
      />
      <Button
        type="submit"
        size="sm"
        disabled={!text.trim() || upsertDefinition.isPending}
      >
        {t("onboarding.checklist.stepContextSaveAction")}
      </Button>
      {upsertDefinition.isError && (
        <MiniFormError message={t("onboarding.checklist.stepContextError")} />
      )}
      {upsertDefinition.isSuccess && (
        <MiniFormSuccess message={t("onboarding.checklist.stepContextSuccess")} />
      )}
    </form>
  );
}

function NoteMiniForm({ slug }: { slug: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  // No boardId: the wizard's note is workspace-level.
  const createNote = useCreateNote(slug);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || createNote.isPending) return;
    createNote.mutate(
      { title: title.trim(), content: body },
      {
        // note_count lives on the dashboard summary — refetch it so the row
        // flips without a page refresh.
        onSuccess: () => {
          setTitle("");
          setBody("");
          queryClient.invalidateQueries({
            queryKey: dashboardKeys.summary(slug),
          });
        },
      },
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <Input
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
          createNote.reset();
        }}
        placeholder={t("onboarding.checklist.stepNotesTitlePlaceholder")}
        className="sm:max-w-md"
      />
      <Textarea
        value={body}
        onChange={(event) => {
          setBody(event.target.value);
          createNote.reset();
        }}
        placeholder={t("onboarding.checklist.stepNotesBodyPlaceholder")}
        className="sm:max-w-md"
      />
      <Button
        type="submit"
        size="sm"
        disabled={!title.trim() || createNote.isPending}
      >
        {t("onboarding.checklist.stepNotesCreateAction")}
      </Button>
      {createNote.isError && (
        <MiniFormError message={t("onboarding.checklist.stepNotesError")} />
      )}
      {createNote.isSuccess && (
        <MiniFormSuccess message={t("onboarding.checklist.stepNotesSuccess")} />
      )}
    </form>
  );
}

// The wizard never hands out owner — ownership stays a deliberate act in
// workspace settings.
const INVITABLE_ROLES: WorkspaceRole[] = ["member", "admin", "viewer"];

interface MemberRowDraft {
  email: string;
  role: WorkspaceRole;
}

function MembersMiniForm({ slug }: { slug: string }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<MemberRowDraft[]>([
    { email: "", role: "member" },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [invitedCount, setInvitedCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const addMember = useAddMember(slug);

  function updateRow(index: number, patch: Partial<MemberRowDraft>) {
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
    setInvitedCount(0);
    setFailedCount(0);
  }

  // One mutation per filled row, all awaited before reporting — the caller
  // must never see "invited" for a row whose request failed. Same
  // Promise.allSettled contract as BoardCardInputs.
  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const filled = rows.filter((row) => row.email.trim());
    if (filled.length === 0 || submitting) return;

    setSubmitting(true);
    setInvitedCount(0);
    setFailedCount(0);
    const results = await Promise.allSettled(
      filled.map((row) =>
        addMember.mutateAsync({ email: row.email.trim(), role: row.role }),
      ),
    );
    setSubmitting(false);

    const failed = results.filter((r) => r.status === "rejected").length;
    setFailedCount(failed);
    setInvitedCount(results.length - failed);
    // Only the rows that landed clear; a failed address stays editable.
    if (failed === 0) setRows([{ email: "", role: "member" }]);
  }

  const hasAnyEmail = rows.some((row) => row.email.trim());

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      {rows.map((row, index) => (
        <div key={index} className="flex flex-col gap-2 sm:flex-row">
          <Input
            type="email"
            value={row.email}
            onChange={(event) => updateRow(index, { email: event.target.value })}
            placeholder={t("onboarding.checklist.stepMembersEmailPlaceholder")}
            className="sm:max-w-xs"
          />
          {/* Native select: correct combobox semantics without the overlay
              machinery of the shadcn Select — right-sized for an inline row. */}
          <select
            value={row.role}
            onChange={(event) =>
              updateRow(index, { role: event.target.value as WorkspaceRole })
            }
            aria-label={t("onboarding.checklist.stepMembersRoleLabel")}
            className="h-[36px] rounded-sm border border-control bg-background px-[10px] text-body text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {INVITABLE_ROLES.map((role) => (
              <option key={role} value={role}>
                {t(`members.roles.${role}`)}
              </option>
            ))}
          </select>
        </div>
      ))}
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={!hasAnyEmail || submitting}>
          {t("onboarding.checklist.stepMembersAddAction")}
        </Button>
        <button
          type="button"
          onClick={() =>
            setRows((current) => [...current, { email: "", role: "member" }])
          }
          className="text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          {t("onboarding.checklist.stepMembersAddRow")}
        </button>
      </div>
      {failedCount > 0 && (
        <MiniFormError
          message={t("onboarding.checklist.stepMembersFailedError", {
            count: failedCount,
          })}
        />
      )}
      {invitedCount > 0 && (
        <MiniFormSuccess
          message={t("onboarding.checklist.stepMembersSuccess", {
            count: invitedCount,
          })}
        />
      )}
    </form>
  );
}

function ChannelMiniForm({ slug }: { slug: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  // Suggested default, not sample data — submitted untouched it becomes the
  // workspace's first real channel.
  const [name, setName] = useState("general");
  const createChannel = useCreateChannel(slug);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || createChannel.isPending) return;
    // The wizard only asks for a name; channel_type/contact_value are
    // required by the API, so it picks the quietest valid defaults.
    createChannel.mutate(
      { name: name.trim(), channel_type: "other", contact_value: "" },
      {
        // channel_count is summary-derived — same refetch obligation as notes.
        onSuccess: () => {
          setName("");
          queryClient.invalidateQueries({
            queryKey: dashboardKeys.summary(slug),
          });
        },
      },
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            createChannel.reset();
          }}
          placeholder={t("onboarding.checklist.stepChannelsNamePlaceholder")}
          className="sm:max-w-xs"
        />
        <Button
          type="submit"
          size="sm"
          disabled={!name.trim() || createChannel.isPending}
        >
          {t("onboarding.checklist.stepChannelsCreateAction")}
        </Button>
      </div>
      {createChannel.isError && (
        <MiniFormError message={t("onboarding.checklist.stepChannelsError")} />
      )}
      {createChannel.isSuccess && (
        <MiniFormSuccess message={t("onboarding.checklist.stepChannelsSuccess")} />
      )}
    </form>
  );
}

function inferGitProvider(url: string): GitProvider {
  if (url.includes("github")) return "github";
  if (url.includes("gitlab")) return "gitlab";
  if (url.includes("bitbucket")) return "bitbucket";
  return "other";
}

function RepoMiniForm({ slug, boardId }: { slug: string; boardId: string }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const createGitRepo = useCreateGitRepo(slug, boardId);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!url.trim() || !name.trim() || createGitRepo.isPending) return;
    createGitRepo.mutate(
      {
        name: name.trim(),
        url: url.trim(),
        provider: inferGitProvider(url),
      },
      {
        onSuccess: () => {
          setUrl("");
          setName("");
        },
      },
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <Input
        value={url}
        onChange={(event) => {
          setUrl(event.target.value);
          createGitRepo.reset();
        }}
        placeholder={t("onboarding.checklist.stepReposUrlPlaceholder")}
        className="sm:max-w-md"
      />
      <Input
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          createGitRepo.reset();
        }}
        placeholder={t("onboarding.checklist.stepReposNamePlaceholder")}
        className="sm:max-w-xs"
      />
      <Button
        type="submit"
        size="sm"
        disabled={!url.trim() || !name.trim() || createGitRepo.isPending}
      >
        {t("onboarding.checklist.stepReposCreateAction")}
      </Button>
      {createGitRepo.isError && (
        <MiniFormError message={t("onboarding.checklist.stepReposError")} />
      )}
      {createGitRepo.isSuccess && (
        <MiniFormSuccess message={t("onboarding.checklist.stepReposSuccess")} />
      )}
    </form>
  );
}
