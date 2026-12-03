// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { formatBytes, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  ImportFailureView,
  LeaveOutCandidateFile,
} from "./import-failure";

type OverLimitView = Extract<ImportFailureView, { kind: "over-limit" }>;
type UnimportablePathsView = Extract<
  ImportFailureView,
  { kind: "unimportable-paths" }
>;

// A skill without its manifest is not a skill: it is never offered.
const SKILL_MANIFEST = "SKILL.md";

interface ImportLeaveOutPanelProps {
  skillName: string | null;
  view: OverLimitView | UnimportablePathsView;
  disabled: boolean;
  /** Resends the import without these paths. */
  onLeaveOut: (paths: string[]) => void;
}

/** A skill that cannot land whole: which files stand in the way, and the
 * choice to import the rest without them. */
export function ImportLeaveOutPanel({
  skillName,
  view,
  disabled,
  onLeaveOut,
}: ImportLeaveOutPanelProps) {
  return (
    <section className="space-y-3 rounded-[var(--radius-md)] border border-border/70 bg-[color:var(--color-surface-1)] p-3">
      <div className="space-y-1">
        {skillName && (
          <p className="break-all font-mono text-xs font-semibold text-foreground">
            {skillName}
          </p>
        )}
        {/* Focus stays on the button that sent the import, so the refusal
            is announced rather than found. */}
        <p role="alert" className="text-sm text-foreground">
          {view.message}
        </p>
      </div>
      {view.kind === "over-limit" ? (
        <FileChecklist view={view} disabled={disabled} onLeaveOut={onLeaveOut} />
      ) : (
        <NamedPaths view={view} disabled={disabled} onLeaveOut={onLeaveOut} />
      )}
    </section>
  );
}

function FileChecklist({
  view,
  disabled,
  onLeaveOut,
}: Omit<ImportLeaveOutPanelProps, "skillName"> & { view: OverLimitView }) {
  const { t } = useTranslation();
  const [leftOutPaths, setLeftOutPaths] = useState<string[]>([]);

  const offeredFiles = useMemo(
    () =>
      view.files
        .filter((file) => file.path !== SKILL_MANIFEST)
        .sort((a, b) => b.size - a.size),
    [view.files],
  );
  const sizeOf = (files: LeaveOutCandidateFile[]) =>
    files.reduce((sum, file) => sum + file.size, 0);
  const leftOutFiles = offeredFiles.filter((file) =>
    leftOutPaths.includes(file.path),
  );

  // Kept is what the import would still hold, from the server's totals of
  // the whole skill: the list may name only some of its files.
  const countsFiles = view.rule === "max_files";
  const total = countsFiles ? view.filesTotal : view.bytesTotal;
  const keptOf = (leftOut: LeaveOutCandidateFile[]) =>
    total === null
      ? null
      : total - (countsFiles ? leftOut.length : sizeOf(leftOut));
  const kept = keptOf(leftOutFiles);
  const keptWithoutEveryListedFile = keptOf(offeredFiles);
  const fitsTheLimit = kept !== null && kept <= view.limit;
  // Even every listed file is not enough: any selection is progress, and the
  // next refusal lists what else has to go.
  const needsMoreThanListed =
    keptWithoutEveryListedFile !== null &&
    keptWithoutEveryListedFile > view.limit;
  const mayImportWithout =
    leftOutPaths.length > 0 &&
    (fitsTheLimit || needsMoreThanListed || kept === null);
  // The totals count SKILL.md, which the server no longer lists (an older
  // one did): only files beyond it make the list partial.
  const listsManifest = view.files.some((file) => file.path === SKILL_MANIFEST);
  const unlistedFilesThatCanGo =
    view.filesTotal - view.files.length - (listsManifest ? 0 : 1);
  const listsSomeFiles = unlistedFilesThatCanGo > 0;

  function toggle(path: string, leaveOut: boolean) {
    setLeftOutPaths((current) =>
      leaveOut ? [...current, path] : current.filter((other) => other !== path),
    );
  }

  return (
    <>
      <ul
        aria-label={t("skills.import.errors.leaveOutLegend")}
        className="max-h-56 space-y-1.5 overflow-y-auto rounded-[var(--radius-md)] border border-border/60 bg-card/60 p-2.5"
      >
        {offeredFiles.map((file) => (
          <li key={file.path}>
            <Checkbox
              checked={leftOutPaths.includes(file.path)}
              onCheckedChange={(leaveOut) => toggle(file.path, leaveOut)}
              disabled={disabled}
              label={
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="break-all font-mono text-xs font-normal">
                    {file.path}
                  </span>
                  <span className="text-xs font-normal tabular-nums text-muted-foreground">
                    {formatBytes(file.size)}
                  </span>
                </span>
              }
            />
          </li>
        ))}
      </ul>
      {(listsSomeFiles || needsMoreThanListed) && (
        <div className="space-y-1 text-xs text-muted-foreground">
          {/* Only a backend that sends the size lists the largest first. */}
          {listsSomeFiles && (
            <p>
              {t(
                view.bytesTotal === null
                  ? "skills.import.errors.leaveOutShowingSome"
                  : "skills.import.errors.leaveOutShowingLargest",
                {
                  shown: formatNumber(offeredFiles.length),
                  total: formatNumber(view.filesTotal),
                },
              )}
            </p>
          )}
          {needsMoreThanListed && (
            <p>{t("skills.import.errors.leaveOutMoreNeeded")}</p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {kept !== null && (
          <p
            aria-live="polite"
            className={cn(
              "text-xs font-medium tabular-nums",
              fitsTheLimit
                ? "text-muted-foreground"
                : "text-amber-700 dark:text-amber-300",
            )}
          >
            {countsFiles
              ? t("skills.import.errors.leaveOutCounterFiles", {
                  kept: formatNumber(kept),
                  limit: formatNumber(view.limit),
                })
              : t("skills.import.errors.leaveOutCounterSize", {
                  kept: formatBytes(kept),
                  limit: formatBytes(view.limit),
                })}
          </p>
        )}
        <Button
          type="button"
          size="sm"
          className="ml-auto"
          disabled={disabled || !mayImportWithout}
          onClick={() => onLeaveOut(leftOutPaths)}
        >
          {t("skills.import.errors.importWithoutSelected")}
        </Button>
      </div>
    </>
  );
}

function NamedPaths({
  view,
  disabled,
  onLeaveOut,
}: Omit<ImportLeaveOutPanelProps, "skillName"> & {
  view: UnimportablePathsView;
}) {
  const { t } = useTranslation();
  return (
    <>
      <ul className="max-h-40 space-y-1 overflow-y-auto rounded-[var(--radius-md)] border border-border/60 bg-card/60 p-2.5">
        {view.paths.map((path) => (
          <li key={path} className="break-all font-mono text-xs text-foreground">
            {path}
          </li>
        ))}
      </ul>
      {view.leaveOut === "offered" && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            {t("skills.import.errors.unsupportedNamesQuestion")}
          </p>
          <Button
            type="button"
            size="sm"
            disabled={disabled}
            onClick={() => onLeaveOut(view.paths)}
          >
            {t("skills.import.errors.importWithout")}
          </Button>
        </div>
      )}
      {view.leaveOut === "too-many" && (
        <p className="text-sm text-muted-foreground">
          {t("skills.import.errors.tooManyToLeaveOut")}
        </p>
      )}
    </>
  );
}
