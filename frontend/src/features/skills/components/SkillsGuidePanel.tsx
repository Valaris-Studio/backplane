// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { gsap } from "gsap";
import { ChevronDown, GraduationCap, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useBoards } from "@/features/kanban/api/use-boards";
import { prefersReducedMotion } from "@/lib/animations";
import { cn } from "@/lib/utils";
import {
  useSkillsGuideState,
  useSkillsGuideTrack,
  type SkillsGuideDefaultState,
  type SkillsGuideTrack,
} from "../hooks/use-skills-guide-state";
import { GuideText } from "./guide/GuideText";
import { RunsTrack, SessionsTrack } from "./guide/GuideTracks";
import { promptSafeValues } from "./guide/prompt-values";

const TRACKS: SkillsGuideTrack[] = ["sessions", "runs"];

const ICON_BUTTON =
  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-[background-color,color] duration-200 hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function SkillsGuidePanel({
  workspaceSlug,
  defaultState = "expanded",
  selectedSkillSlug = null,
  onDismissed,
}: {
  workspaceSlug: string;
  // What to show while the person has not chosen; never written to storage.
  defaultState?: SkillsGuideDefaultState;
  /** A skill the library found in its list, never the raw `?skill=`: a link
   * can put any text there, and the prompts are pasted into agents. */
  selectedSkillSlug?: string | null;
  /** The dismiss button is about to vanish: focus belongs somewhere else. */
  onDismissed?: () => void;
}) {
  const { t } = useTranslation();
  const guide = useSkillsGuideState(workspaceSlug, defaultState);
  const { chosenTrack, chooseTrack } = useSkillsGuideTrack(workspaceSlug);
  const { data: boards } = useBoards(workspaceSlug);
  const baseId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const exitTween = useRef<gsap.core.Tween | null>(null);
  // The stored state flips to dismissed before the exit tween starts, so this
  // remembers what to keep drawing until the tween ends.
  const [leavingFrom, setLeavingFrom] = useState<SkillsGuideDefaultState | null>(null);

  const previousState = useRef(guide.state);
  useEffect(() => {
    const cameBack =
      previousState.current === "dismissed" && guide.state !== "dismissed";
    previousState.current = guide.state;
    if (!cameBack) return;
    // The header button can reopen the guide while it is still tweening out.
    exitTween.current?.kill();
    const card = cardRef.current;
    if (!card) return;
    gsap.set(card, { clearProps: "opacity,visibility,height" });
    // Optional call: some embedded webviews ship without the method.
    card.scrollIntoView?.({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "nearest",
    });
  }, [guide.state]);

  useEffect(() => () => void exitTween.current?.kill(), []);

  const shownState = guide.state === "dismissed" ? leavingFrom : guide.state;
  if (!shownState) return null;
  const isExpanded = shownState === "expanded";

  const dismiss = () => {
    const card = cardRef.current;
    const animatesOut = card !== null && !prefersReducedMotion();
    setLeavingFrom(animatesOut ? shownState : null);
    // Persist first: a reload mid-exit-tween must not resurrect the guide.
    guide.dismiss();
    onDismissed?.();
    if (!animatesOut) return;
    exitTween.current = gsap.to(card, {
      autoAlpha: 0,
      height: 0,
      duration: 0.22,
      ease: "power2.in",
      onComplete: () => setLeavingFrom(null),
    });
  };

  // The whole collapsed row expands for a pointer; the chevron button stays
  // the one control keyboards and screen readers use.
  const expandFromRow = (event: MouseEvent<HTMLDivElement>) => {
    if ((event.target as Element).closest("button")) return;
    guide.expand();
  };

  const workspaceRunsLoops = boards?.some((board) => board.loop_configured);
  const track: SkillsGuideTrack =
    chosenTrack ?? (workspaceRunsLoops ? "runs" : "sessions");
  // With several boards any one of them would be a guess.
  const onlyBoard = boards?.length === 1 ? boards[0] : undefined;
  const promptValues = promptSafeValues({
    workspace: workspaceSlug,
    board: onlyBoard?.slug,
    skill: selectedSkillSlug,
  });

  const titleId = `${baseId}-title`;
  const panelId = `${baseId}-panel`;
  const tabIdOf = (candidate: SkillsGuideTrack) => `${baseId}-tab-${candidate}`;

  const moveBetweenTabs = (event: KeyboardEvent<HTMLDivElement>) => {
    const otherTrack = TRACKS[(TRACKS.indexOf(track) + 1) % TRACKS.length];
    const targetByKey: Record<string, SkillsGuideTrack | undefined> = {
      ArrowRight: otherTrack,
      ArrowLeft: otherTrack,
      Home: TRACKS[0],
      End: TRACKS[TRACKS.length - 1],
    };
    const target = targetByKey[event.key];
    if (!target) return;
    event.preventDefault();
    chooseTrack(target);
    document.getElementById(tabIdOf(target))?.focus();
  };

  return (
    <Card
      ref={cardRef}
      role="region"
      aria-labelledby={titleId}
      className="overflow-hidden"
    >
      <div
        onClick={isExpanded ? undefined : expandFromRow}
        className={cn(
          "flex min-h-11 items-center gap-3 py-1.5 pl-[var(--card-padding)] pr-2",
          !isExpanded && "cursor-pointer",
        )}
      >
        <GraduationCap className="h-4 w-4 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3">
          <h2
            id={titleId}
            className="shrink-0 text-sm font-semibold text-foreground"
          >
            {t("skills.guide.title")}
          </h2>
          {isExpanded ? null : (
            <p className="text-xs leading-5 text-muted-foreground sm:truncate sm:text-sm">
              {t("skills.guide.summary")}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-expanded={isExpanded}
                aria-label={t("a11y.skills.collapseGuide")}
                onClick={isExpanded ? guide.collapse : guide.expand}
                className={ICON_BUTTON}
              >
                <ChevronDown
                  aria-hidden
                  className={cn(
                    "h-4 w-4 motion-safe:transition-transform motion-safe:duration-200",
                    isExpanded && "rotate-180",
                  )}
                />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {t(isExpanded ? "skills.guide.collapse" : "skills.guide.expand")}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={t("a11y.skills.dismissGuide")}
                onClick={dismiss}
                className={ICON_BUTTON}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" variant="info" avoidCollisions>
              {t("skills.guide.dismissHelp")}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      {isExpanded ? (
        <div className="@container space-y-4 border-t border-border/60 px-[var(--card-padding)] pb-[var(--card-padding)] pt-3">
          <p className="max-w-3xl text-sm leading-6 text-muted-foreground">
            <GuideText text={t("skills.guide.intro")} />
          </p>
          <div
            role="tablist"
            aria-label={t("skills.guide.tracks.label")}
            onKeyDown={moveBetweenTabs}
            className="flex gap-0.5 rounded-[var(--radius-md)] border border-border/60 bg-[color:var(--color-surface-2)] p-0.5 sm:inline-flex"
          >
            {TRACKS.map((candidate) => (
              <button
                key={candidate}
                id={tabIdOf(candidate)}
                type="button"
                role="tab"
                aria-selected={track === candidate}
                aria-controls={panelId}
                tabIndex={track === candidate ? 0 : -1}
                onClick={() => chooseTrack(candidate)}
                className={cn(
                  "min-h-9 flex-1 rounded-[var(--radius-cap)] px-3 py-1.5 text-xs font-semibold leading-tight transition-[background-color,color,box-shadow] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none sm:text-sm",
                  track === candidate
                    ? "bg-card text-foreground shadow-soft"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(`skills.guide.tracks.${candidate}`)}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={panelId} aria-labelledby={tabIdOf(track)}>
            {track === "sessions" ? (
              <SessionsTrack values={promptValues} />
            ) : (
              <RunsTrack
                workspaceSlug={workspaceSlug}
                boards={boards}
                values={promptValues}
              />
            )}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
