// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useIsMutating, useMutationState } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  CircleCheck,
  CircleDashed,
  CircleSlash,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SkillImportedSource, SkillUpstreamCheck } from "@/types/skill";
import { GuideText } from "../guide/GuideText";
import {
  upstreamCheckMutationKey,
  useCheckSkillUpstream,
} from "../../api/use-skill-import";
import {
  compareUrl,
  describeUpstreamCheckFailure,
  isRepositoryRoot,
  shortCommit,
  skillFolderOf,
  timeAgo,
} from "./skill-origin";

// "5 minutes ago" moves on by the minute; re-reading it more often only
// risks the words changing while someone reads them.
const RELATIVE_TIME_REFRESH_MS = 60_000;

interface SkillUpdateCheckProps {
  workspaceSlug: string;
  skillSlug: string;
  source: SkillImportedSource;
  storedCheck: SkillUpstreamCheck | null;
  archived: boolean;
  /** Anyone who may import may check; everyone else reads the last answer. */
  mayCheck: boolean;
  /** Absent when no import dialog is mounted to land the update in. */
  onGetUpdate?: () => void;
}

interface StatusLineContent {
  icon: ReactNode;
  // Announced when it changes.
  text: ReactNode;
  // When the stored answer was given: it changes by the minute, so it stays
  // out of the live region.
  checkedWhen?: string;
  muted?: boolean;
}

/** The last answer about the skill's source, and the button that asks
 * again. Nothing here runs on its own: every request is a press. */
export function SkillUpdateCheck({
  workspaceSlug,
  skillSlug,
  source,
  storedCheck,
  archived,
  mayCheck,
  onGetUpdate,
}: SkillUpdateCheckProps) {
  const { t, i18n } = useTranslation();
  const checkUpstream = useCheckSkillUpstream(workspaceSlug, skillSlug);
  const checkMutationKey = upstreamCheckMutationKey(workspaceSlug, skillSlug);
  // Counts a check this pane started before it was last unmounted, too.
  const checking = useIsMutating({ mutationKey: checkMutationKey }) > 0;
  // Read from the mutation cache, not kept here: a check that fails while
  // another skill is open still says so when the person comes back.
  const latestCheck = useMutationState({
    filters: { mutationKey: checkMutationKey },
    select: (mutation) => mutation.state,
  }).at(-1);
  // Set on the press itself: a double click lands before React re-renders.
  const pressed = useRef(false);
  useMinuteTick(storedCheck !== null);

  // A wait the server names counts from when the check was sent: a refusal
  // answers before GitHub is asked anything.
  const failureView =
    latestCheck?.status === "error"
      ? describeUpstreamCheckFailure(
          latestCheck.error,
          latestCheck.submittedAt,
          t,
          i18n,
        )
      : null;
  const blockedReason = archived
    ? t("skills.update.archived")
    : source.ref_kind === "commit"
      ? t("skills.update.fixedCommit")
      : failureView?.kind === "blocked"
        ? failureView.message
        : null;
  const retryFrom = failureView?.kind === "retry" ? failureView.retryFrom : null;
  const waitingToRetry = useIsBefore(retryFrom);
  const offersCheck = mayCheck && blockedReason === null;

  function check() {
    if (pressed.current || checking) return;
    pressed.current = true;
    checkUpstream.mutate(undefined, {
      onSettled: () => {
        pressed.current = false;
      },
    });
  }

  const result: StatusLineContent = checking
    ? {
        icon: <Loader2 className="motion-safe:animate-spin" />,
        text: t("skills.update.checking", { source: source.source }),
      }
    : storedCheck
      ? storedCheckContent(storedCheck, source, t)
      : blockedReason
        ? { icon: <Info />, text: blockedReason }
        : { icon: <CircleDashed />, text: t("skills.update.never"), muted: true };

  // A failed check never replaces the stored answer: it is said under it,
  // as is a reason why no check can run now.
  const failureNotice =
    !checking && failureView?.kind === "retry" ? failureView.message : null;
  const blockedNotice =
    !checking && storedCheck && blockedReason ? blockedReason : null;

  const offersUpdate =
    !checking &&
    storedCheck?.result === "update_available" &&
    storedCheck.upstream !== null;

  return (
    <div className="space-y-2.5 border-t border-border/60 pt-2.5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        {/* pt-1.5 centres the first line on the h-8 button beside it. */}
        <div className="min-w-0 flex-1 space-y-1.5 pt-1.5">
          {/* The same line in every state, so its live region outlives each
              change and the new outcome is read out. */}
          <StatusLine
            icon={result.icon}
            muted={result.muted}
            trailing={result.checkedWhen}
          >
            <span role="status">{result.text}</span>
          </StatusLine>
          <div role="status" className="space-y-1.5 empty:hidden">
            {blockedNotice && (
              <StatusLine icon={<Info />}>{blockedNotice}</StatusLine>
            )}
            {failureNotice && (
              <StatusLine
                icon={<TriangleAlert className="text-[color:var(--color-warning-foreground)]" />}
              >
                {failureNotice}
              </StatusLine>
            )}
          </div>
        </div>
        {offersCheck && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            disabled={checking || waitingToRetry}
            onClick={check}
          >
            <RefreshCw aria-hidden />
            {storedCheck || failureView
              ? t("skills.update.checkAgain")
              : t("skills.update.check")}
          </Button>
        )}
      </div>

      {offersUpdate && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pl-6">
          {offersCheck && onGetUpdate && (
            <Button type="button" size="sm" onClick={onGetUpdate}>
              {t("skills.update.getAsDraft")}
            </Button>
          )}
          <a
            href={compareUrl(source.source, storedCheck)}
            target="_blank"
            rel="noreferrer"
            className={cn(
              buttonVariants({ variant: "link", size: "sm" }),
              "h-auto gap-1 px-0",
            )}
          >
            {t("skills.update.viewOnGithub")}
            <ExternalLink aria-hidden className="h-3.5 w-3.5" />
          </a>
        </div>
      )}
    </div>
  );
}

function storedCheckContent(
  check: SkillUpstreamCheck,
  source: SkillImportedSource,
  t: ReturnType<typeof useTranslation>["t"],
): StatusLineContent {
  const when = timeAgo(check.checked_at, t("skills.update.justNow"));
  const checkedBy = t("skills.update.checkedBy", {
    when,
    name: check.checked_by.user_name,
  });

  if (check.result === "up_to_date") {
    return {
      icon: <CircleCheck className="text-success" />,
      text: source.ref
        ? t("skills.update.upToDate", { ref: source.ref })
        : t("skills.update.upToDateDefaultBranch"),
      checkedWhen: checkedBy,
    };
  }

  if (check.result === "update_available") {
    return {
      icon: <span className="block h-2 w-2 shrink-0 rounded-full bg-warning" />,
      text: t("skills.update.available", {
        commit: shortCommit(check.imported.commit),
      }),
      checkedWhen: t("skills.update.checkedAt", { when }),
    };
  }

  return {
    icon: <CircleSlash className="text-destructive" />,
    text: (
      <>
        <GuideText text={goneSentence(check, source, t)} />{" "}
        <span className="text-muted-foreground">
          {t("skills.update.goneNote")}
        </span>
      </>
    ),
    checkedWhen: checkedBy,
  };
}

function goneSentence(
  check: SkillUpstreamCheck,
  source: SkillImportedSource,
  t: ReturnType<typeof useTranslation>["t"],
) {
  const repository = source.source;
  switch (check.gone_reason) {
    case "source_ref_not_found":
      return source.ref
        ? t("skills.update.goneRef", { source: repository, ref: source.ref })
        : t("skills.update.goneRefUnnamed", { source: repository });
    case "skill_not_found_at_path": {
      const folder = skillFolderOf(source.skill_path);
      const gone = isRepositoryRoot(folder)
        ? t("skills.update.gonePathRoot", { source: repository })
        : t("skills.update.gonePath", { source: repository, path: folder });
      // Only the nearest: a list of guesses reads as a search result.
      const nearest = check.candidates[0];
      return nearest
        ? gone + " " + t("skills.update.goneMoved", { path: nearest })
        : gone;
    }
    default:
      return t("skills.update.goneRepository", { source: repository });
  }
}

function StatusLine({
  icon,
  muted = false,
  trailing,
  children,
}: {
  icon: ReactNode;
  muted?: boolean;
  trailing?: string;
  children: ReactNode;
}) {
  return (
    <p
      className={cn(
        "flex items-start gap-2 text-sm leading-5",
        muted ? "text-muted-foreground" : "text-foreground",
      )}
    >
      <span
        aria-hidden
        className="flex h-5 w-4 shrink-0 items-center justify-center text-muted-foreground [&_svg]:h-4 [&_svg]:w-4"
      >
        {icon}
      </span>
      <span className="min-w-0 break-words">
        {children}
        {trailing && (
          <>
            {" "}
            <span className="text-muted-foreground">{trailing}</span>
          </>
        )}
      </span>
    </p>
  );
}

/** Re-renders once a minute while `active`, so a relative time stays true. */
function useMinuteTick(active: boolean) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(
      () => setTick((tick) => tick + 1),
      RELATIVE_TIME_REFRESH_MS,
    );
    return () => clearInterval(timer);
  }, [active]);
}

/** True until `moment` (epoch ms) passes. Wakes up when it should pass, not
 * on a tick, and re-arms if the clock says it has not passed yet (a timer
 * can fire a little early by `Date`). */
function useIsBefore(moment: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (moment === null) return;
    const remaining = moment - Date.now();
    if (remaining <= 0) {
      if (now < moment) setNow(Date.now());
      return;
    }
    const timer = setTimeout(() => setNow(Date.now()), remaining);
    return () => clearTimeout(timer);
  }, [moment, now]);
  return moment !== null && now < moment;
}
