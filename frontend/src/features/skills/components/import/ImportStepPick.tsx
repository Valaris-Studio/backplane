// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ExternalLink, Files, HardDrive, Loader2 } from "lucide-react";
import { MetaChip } from "@/components/shared/MetaChip";
import { badgeVariants } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatBytes, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  Skill,
  SkillImportCandidate,
  SkillImportLimits,
} from "@/types/skill";
import type { ImportFailureView } from "./import-failure";
import { ImportErrorPanel } from "./ImportErrorPanel";
import { cautionStripClassName, ImportStepLayout } from "./ImportStepLayout";
import type {
  ImportFailure,
  ImportListing,
  ImportRequest,
} from "./use-skill-import-flow";

const COMMIT_SHORT_LENGTH = 7;
const ROOT_PATH = ".";
// Below this the whole list is in view: a filter would only add a control.
const FILTER_APPEARS_ABOVE = 8;

interface ImportStepPickProps {
  listing: ImportListing;
  workspaceSkills: Skill[];
  limits: SkillImportLimits;
  pending: ImportRequest | null;
  failure: ImportFailure | null;
  failureView: Exclude<ImportFailureView, { kind: "blocked" }> | null;
  /** Null while the person's rights are still loading. */
  mayPublish: boolean | null;
  onStart: (request: ImportRequest) => void;
  onRetry: () => void;
  onClearFailure: () => void;
  onBack: () => void;
}

// A listing reads names and descriptions for its first skills only: the rest
// come back with neither, and without a warning.
function wasNotRead(candidate: SkillImportCandidate) {
  return (
    candidate.name === null &&
    candidate.description === null &&
    candidate.warning === null
  );
}

function folderNameOf(candidate: SkillImportCandidate, repository: string) {
  const lastSegment =
    candidate.path === ROOT_PATH
      ? repository.split("/").at(-1)
      : candidate.path.split("/").at(-1);
  return lastSegment || candidate.path;
}

export function ImportStepPick({
  listing,
  workspaceSkills,
  limits,
  pending,
  failure,
  failureView,
  mayPublish,
  onStart,
  onRetry,
  onClearFailure,
  onBack,
}: ImportStepPickProps) {
  const { t } = useTranslation();
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [filterText, setFilterText] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const { target, candidates, candidatesTotal } = listing;
  const repository = target.repository;

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  // A refusal shows above the list, which may be scrolled far down to the
  // skill that was picked.
  useEffect(() => {
    if (failure) scrollAreaRef.current?.scrollTo?.({ top: 0 });
  }, [failure]);

  const importedOrigins = useMemo(
    () => new Set(workspaceSkills.map((skill) => skill.origin)),
    [workspaceSkills],
  );
  // The backend lowercases owner and repository when it writes an origin.
  const originPrefix = "github:" + repository.toLowerCase() + "/";

  const titleOf = (candidate: SkillImportCandidate) =>
    candidate.name ?? folderNameOf(candidate, repository);

  const needle = filterText.trim().toLowerCase();
  const visibleCandidates = candidates.filter(
    (candidate) =>
      needle === "" ||
      [candidate.name, candidate.description, candidate.path].some((field) =>
        (field ?? "").toLowerCase().includes(needle),
      ),
  );
  const readCandidates = visibleCandidates.filter(
    (candidate) => !wasNotRead(candidate),
  );
  const unreadCandidates = visibleCandidates.filter(wasNotRead);
  const selectedCandidate =
    candidates.find((candidate) => candidate.path === selectedPath) ?? null;
  const importing = pending?.kind === "import";

  function importSelected() {
    if (!selectedCandidate) return;
    onStart({
      kind: "import",
      ...target,
      path: selectedCandidate.path,
      skillName: titleOf(selectedCandidate),
    });
  }

  function renderCard(candidate: SkillImportCandidate) {
    return (
      <li key={candidate.path}>
        <CandidateCard
          candidate={candidate}
          title={titleOf(candidate)}
          selected={candidate.path === selectedPath}
          alreadyImported={importedOrigins.has(originPrefix + candidate.path)}
          limits={limits}
          onSelect={() => {
            setSelectedPath(candidate.path);
            // A refusal belongs to the pick it answered.
            if (failure && candidate.path !== selectedPath) onClearFailure();
          }}
        />
      </li>
    );
  }

  return (
    <ImportStepLayout
      scrollAreaRef={scrollAreaRef}
      footer={
        <div className="space-y-2">
          <DialogFooter className="sm:justify-between">
            <Button
              type="button"
              variant="outline"
              disabled={importing}
              onClick={onBack}
            >
              {t("skills.import.pick.back")}
            </Button>
            {candidates.length > 0 && (
              <Button
                type="button"
                disabled={selectedCandidate === null || pending !== null}
                aria-busy={importing || undefined}
                onClick={importSelected}
              >
                {importing && (
                  <Loader2 aria-hidden className="motion-safe:animate-spin" />
                )}
                {t("skills.import.pick.importAsDraft")}
              </Button>
            )}
          </DialogFooter>
          {mayPublish === false && candidates.length > 0 && (
            <p className="text-xs text-muted-foreground sm:text-right">
              {t("skills.import.pick.needsPublisherNote")}
            </p>
          )}
        </div>
      }
    >
      <div className="space-y-0.5">
        <div className="flex items-center gap-1.5">
          <h3
            ref={headingRef}
            tabIndex={-1}
            className="min-w-0 break-words text-base font-semibold text-foreground focus:outline-none"
          >
            {t("skills.import.pick.header", {
              source: repository,
              commit: listing.commit.slice(0, COMMIT_SHORT_LENGTH),
            })}
          </h3>
          <a
            href={`https://github.com/${repository}/tree/${listing.commit}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("skills.import.pick.viewCommit")}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ExternalLink aria-hidden className="h-3.5 w-3.5" />
          </a>
        </div>
        {candidates.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {t("skills.import.pick.found", { count: candidatesTotal })}
          </p>
        )}
      </div>

      {failure && failureView && (
        <ImportErrorPanel
          failure={failure}
          view={
            failureView.kind === "source-refused"
              ? { ...failureView, kind: "notice", retryFrom: "never" }
              : failureView
          }
          busy={pending !== null}
          onRetry={onRetry}
          onStart={onStart}
        />
      )}

      {candidates.length === 0 ? (
        <p className="rounded-[var(--radius-md)] border border-dashed border-border/70 px-4 py-8 text-center text-sm text-muted-foreground">
          {t("skills.import.pick.none", { source: repository })}
        </p>
      ) : (
        <>
          {candidates.length > FILTER_APPEARS_ABOVE && (
            <div className="space-y-1">
              <Input
                type="search"
                value={filterText}
                onChange={(event) => setFilterText(event.target.value)}
                placeholder={t("skills.import.pick.filterPlaceholder")}
                aria-label={t("skills.import.pick.filterPlaceholder")}
              />
              {needle !== "" && unreadCandidates.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {t("skills.import.pick.matchedByFolder", {
                    count: unreadCandidates.length,
                  })}
                </p>
              )}
            </div>
          )}

          {visibleCandidates.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t("skills.import.pick.noFilterMatch")}
            </p>
          )}

          {readCandidates.length > 0 && (
            <ul role="list" className="space-y-2">
              {readCandidates.map(renderCard)}
            </ul>
          )}

          {unreadCandidates.length > 0 && (
            <section className="space-y-2">
              <div className="border-t border-border/60 pt-3">
                <h4 className="text-sm font-medium text-foreground">
                  {t("skills.import.pick.moreHeading")}
                </h4>
                <p className="text-xs text-muted-foreground">
                  {t("skills.import.pick.moreNote")}
                </p>
              </div>
              <ul role="list" className="space-y-2">
                {unreadCandidates.map(renderCard)}
              </ul>
            </section>
          )}

          {candidatesTotal > candidates.length && (
            <p className="text-xs text-muted-foreground">
              {t("skills.import.pick.truncated", {
                shown: formatNumber(candidates.length),
                total: formatNumber(candidatesTotal),
              })}
            </p>
          )}
        </>
      )}
    </ImportStepLayout>
  );
}

function CandidateCard({
  candidate,
  title,
  selected,
  alreadyImported,
  limits,
  onSelect,
}: {
  candidate: SkillImportCandidate;
  title: string;
  selected: boolean;
  alreadyImported: boolean;
  limits: SkillImportLimits;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const unreadable = candidate.warning !== null;
  const overFileLimit = candidate.files > limits.max_files;
  const overSizeLimit = candidate.bytes > limits.max_bundle_bytes;

  // Spans throughout: a button may only hold phrasing content.
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={unreadable}
      onClick={onSelect}
      className={cn(
        "flex w-full flex-col gap-1.5 rounded-[var(--radius-md)] border p-3 text-left transition-[border-color,background-color,box-shadow] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected
          ? "border-primary/70 bg-primary/[0.06] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-primary)_55%,transparent)]"
          : "border-border/70 bg-[color:var(--color-surface-1)] hover:border-primary/40",
        unreadable && "cursor-not-allowed opacity-80 hover:border-border/70",
      )}
    >
      <span className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="break-words text-sm font-semibold text-foreground">
            {title}
          </span>
          {selected && (
            <Check aria-hidden className="h-4 w-4 shrink-0 text-primary" />
          )}
        </span>
        <span className="flex shrink-0 items-center gap-3 text-xs tabular-nums">
          <MetaChip field="files" active={false} icon={Files}>
            {t("skills.import.pick.files", { count: candidate.files })}
          </MetaChip>
          <MetaChip field="size" active={false} icon={HardDrive}>
            {formatBytes(candidate.bytes)}
          </MetaChip>
        </span>
      </span>

      {candidate.description ? (
        <span className="line-clamp-2 text-sm text-muted-foreground">
          {candidate.description}
        </span>
      ) : (
        !unreadable && (
          <span className="text-sm italic text-muted-foreground">
            {t("skills.import.pick.descriptionNotRead")}
          </span>
        )
      )}

      <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="break-all font-mono text-xs text-muted-foreground">
          {candidate.path === ROOT_PATH
            ? t("skills.import.pick.root")
            : candidate.path}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {overFileLimit && (
            <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
              {t("skills.import.pick.overFiles", {
                limit: formatNumber(limits.max_files),
              })}
            </span>
          )}
          {overSizeLimit && (
            <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
              {t("skills.import.pick.overSize", {
                size: formatBytes(limits.max_bundle_bytes),
              })}
            </span>
          )}
          {alreadyImported && (
            <span className={badgeVariants({ variant: "secondary", size: "sm" })}>
              {t("skills.import.pick.alreadyImported")}
            </span>
          )}
        </span>
      </span>

      {candidate.warning !== null && (
        <span className={cn(cautionStripClassName, "block px-2.5 py-1.5 text-xs")}>
          {t("skills.import.pick.cannotRead", { reason: candidate.warning })}
        </span>
      )}
    </button>
  );
}
