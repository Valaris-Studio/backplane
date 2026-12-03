// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { LineDiff } from "@/components/shared/LineDiff";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SkillFileDiff } from "@/types/skill";
import { useSkillVersionDiff } from "../api/use-skills";

// The wire says "deleted"; people read "Removed".
const CHANGE_PRESENTATION: Record<
  SkillFileDiff["change"],
  { labelKey: string; badge: BadgeProps["variant"]; textClass: string }
> = {
  added: {
    labelKey: "skills.history.diff.added",
    badge: "success",
    textClass: "bg-success/15 text-[color:var(--color-success-foreground)]",
  },
  deleted: {
    labelKey: "skills.history.diff.removed",
    badge: "destructive",
    textClass: "bg-destructive/15 text-destructive",
  },
  modified: {
    labelKey: "skills.history.diff.modified",
    badge: "outline",
    textClass: "",
  },
};

function executableChangeKey(file: SkillFileDiff) {
  const { before_executable: before, after_executable: after } = file;
  // Loose null check on purpose: a side is null where the file does not
  // exist and absent in payloads that predate the fields. Neither is a change.
  if (before == null || after == null || before === after) return null;
  return after
    ? "skills.history.diff.madeExecutable"
    : "skills.history.diff.madeNotExecutable";
}

function BinaryChange({ file }: { file: SkillFileDiff }) {
  const { t } = useTranslation();
  const before = formatBytes(file.before_size ?? 0);
  const after = formatBytes(file.after_size ?? 0);
  return (
    <p className="text-xs text-muted-foreground">
      {file.change === "added"
        ? t("skills.history.diff.binaryAdded", { size: after })
        : file.change === "deleted"
          ? t("skills.history.diff.binaryRemoved", { size: before })
          : t("skills.history.diff.binaryChanged", { before, after })}
    </p>
  );
}

function ChangedFile({ file }: { file: SkillFileDiff }) {
  const { t } = useTranslation();
  const presentation = CHANGE_PRESENTATION[file.change];
  const executableChange = executableChangeKey(file);
  // A mode-only change has identical text on both sides: a line diff would
  // claim "no differences" right under a file that did change.
  const isExecutableOnlyChange =
    executableChange !== null && file.before === file.after;

  return (
    <li data-testid="skill-diff-file" className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <code className="break-all font-mono text-xs text-foreground">
          {file.path}
        </code>
        <Badge variant={presentation.badge} size="sm">
          {t(presentation.labelKey)}
        </Badge>
      </div>
      {executableChange && (
        <p className="text-xs text-muted-foreground">{t(executableChange)}</p>
      )}
      {file.binary ? (
        <BinaryChange file={file} />
      ) : file.change === "modified" ? (
        !isExecutableOnlyChange && (
          <LineDiff
            before={file.before ?? ""}
            after={file.after ?? ""}
            ariaLabel={file.path}
          />
        )
      ) : (
        <pre
          className={cn(
            "overflow-x-auto whitespace-pre-wrap break-all rounded-md border px-2 py-1 font-mono text-xs",
            presentation.textClass,
          )}
        >
          {file.after ?? file.before}
        </pre>
      )}
    </li>
  );
}

interface SkillVersionDiffProps {
  id: string;
  slug: string;
  skillSlug: string;
  version: number;
  /** Null for the first version of the skill, whatever its number. */
  previousVersion: number | null;
}

/** What one version changed, file by file, against the version before it,
 * whatever that version's status. */
export function SkillVersionDiff({
  id,
  slug,
  skillSlug,
  version,
  previousVersion,
}: SkillVersionDiffProps) {
  const { t } = useTranslation();
  const isFirstVersion = previousVersion === null;
  const diffQuery = useSkillVersionDiff(
    slug,
    skillSlug,
    // Zero is no version: the read is never sent.
    previousVersion ?? 0,
    version,
  );

  return (
    <section
      id={id}
      data-testid="skill-version-diff"
      className="space-y-3 rounded-[var(--radius-md)] border border-border/70 p-3"
    >
      <header>
        <h4 className="text-sm font-medium text-foreground">
          {t("skills.history.diff.title", { version })}
        </h4>
        {!isFirstVersion && (
          <p className="text-xs text-muted-foreground">
            {t("skills.history.diff.comparedWith", {
              version: previousVersion,
            })}
          </p>
        )}
      </header>
      {isFirstVersion ? (
        <p className="text-sm text-muted-foreground">
          {t("skills.history.diff.firstVersion")}
        </p>
      ) : diffQuery.isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : diffQuery.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t("skills.history.diff.loadError")}
        </p>
      ) : diffQuery.data?.files.length ? (
        <ul className="space-y-3">
          {diffQuery.data.files.map((file) => (
            <ChangedFile key={file.path} file={file} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("skills.history.diff.noChanges")}
        </p>
      )}
    </section>
  );
}
