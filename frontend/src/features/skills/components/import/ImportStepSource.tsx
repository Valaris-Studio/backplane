// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { SkillSource } from "@/types/skill";
import { SourceNoteTooltip } from "../library/SourceNoteTooltip";
import type { ImportFailureView } from "./import-failure";
import { importSourceText, parseImportSource } from "./import-source";
import { ImportErrorPanel } from "./ImportErrorPanel";
import { ImportStepLayout } from "./ImportStepLayout";
import type {
  ImportFailure,
  ImportRequest,
} from "./use-skill-import-flow";

// GitHub may take up to a minute on a large repository: say so once the wait
// is long enough to look like a hang.
const SLOW_READ_NOTE_AFTER_MS = 8_000;
const SOURCE_TAGS_SHOWN = 3;

interface ImportStepSourceProps {
  sourceText: string;
  onSourceTextChange: (text: string) => void;
  suggestedSources: SkillSource[];
  pending: ImportRequest | null;
  failure: ImportFailure | null;
  failureView: Exclude<ImportFailureView, { kind: "blocked" }> | null;
  /** True when the person came back from a later step. */
  focusSourceOnMount: boolean;
  onStart: (request: ImportRequest) => void;
  onRetry: () => void;
  onCancelPending: () => void;
  onClearFailure: () => void;
}

export function ImportStepSource({
  sourceText,
  onSourceTextChange,
  suggestedSources,
  pending,
  failure,
  failureView,
  focusSourceOnMount,
  onStart,
  onRetry,
  onCancelPending,
  onClearFailure,
}: ImportStepSourceProps) {
  const { t } = useTranslation();
  const [shapeRefused, setShapeRefused] = useState(false);
  const sourceInputRef = useRef<HTMLInputElement>(null);
  const sourceInputId = useId();
  const sourceHelpId = useId();
  const sourceErrorId = useId();
  const suggestedHeadingId = useId();

  const parsedSource = parseImportSource(sourceText);
  const pointsAtOneSkill = parsedSource?.kind === "single-skill";
  const sourceRefusal =
    failureView?.kind === "source-refused" ? failureView.message : null;
  const fieldError = shapeRefused
    ? t("skills.import.source.invalidShape")
    : sourceRefusal;

  useEffect(() => {
    if (focusSourceOnMount) sourceInputRef.current?.focus();
  }, [focusSourceOnMount]);

  // Starting a read can unmount the control that had focus (a source card's
  // Browse): a refusal must not leave focus on the page behind the dialog.
  useEffect(() => {
    if (failure) sourceInputRef.current?.focus();
  }, [failure]);

  function submitSource() {
    if (pending) return;
    if (!parsedSource) {
      setShapeRefused(true);
      return;
    }
    // Sent as typed: the backend reads a ref or a skill folder out of it.
    const target = {
      source: sourceText.trim(),
      ref: null,
      repository: parsedSource.repository,
      refName: parsedSource.ref,
    };
    onStart(
      parsedSource.kind === "single-skill"
        ? {
            kind: "import",
            ...target,
            skillName: parsedSource.skillFolderName,
          }
        : { kind: "list", ...target },
    );
  }

  function browse(source: SkillSource) {
    onSourceTextChange(importSourceText(source.source, source.ref));
    setShapeRefused(false);
    onStart({
      kind: "list",
      source: source.source,
      ref: source.ref,
      repository: source.source,
      refName: source.ref,
    });
  }

  function cancelRead() {
    onCancelPending();
    sourceInputRef.current?.focus();
  }

  return (
    <ImportStepLayout>
      <p className="text-sm leading-6 text-muted-foreground">
        {t("skills.import.intro")}
      </p>

      <div className="space-y-1.5">
        <label
          htmlFor={sourceInputId}
          className="text-sm font-medium text-foreground"
        >
          {t("skills.import.source.label")}
        </label>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            ref={sourceInputRef}
            id={sourceInputId}
            value={sourceText}
            placeholder={t("skills.import.source.placeholder")}
            // Read-only, not disabled, while a read is in flight: a disabled
            // field would throw focus out of the dialog.
            readOnly={pending !== null}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={`${sourceHelpId} ${sourceErrorId}`}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            className="font-mono aria-[invalid=true]:border-destructive/70 sm:flex-1"
            onChange={(event) => {
              onSourceTextChange(event.target.value);
              setShapeRefused(false);
              if (failure) onClearFailure();
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") submitSource();
            }}
          />
          <div className="flex items-center gap-1">
            <Button
              type="button"
              className="flex-1 sm:flex-none"
              disabled={pending !== null}
              onClick={submitSource}
            >
              {pending && (
                <Loader2 aria-hidden className="motion-safe:animate-spin" />
              )}
              {pointsAtOneSkill
                ? t("skills.import.source.importThisSkill")
                : t("skills.import.source.findSkills")}
            </Button>
            <SourceNoteTooltip note={t("skills.import.source.budgetHelp")} />
          </div>
        </div>
        <p id={sourceHelpId} className="text-xs text-muted-foreground">
          {pointsAtOneSkill
            ? t("skills.import.source.singleSkillNote")
            : t("skills.import.source.helper")}
        </p>
        <FieldError id={sourceErrorId} messages={fieldError ?? undefined} />
      </div>

      {failure && failureView && failureView.kind !== "source-refused" && (
        <ImportErrorPanel
          failure={failure}
          view={failureView}
          busy={pending !== null}
          onRetry={onRetry}
          onStart={onStart}
        />
      )}

      {pending ? (
        <ReadingRepository
          repository={pending.repository}
          // An import cannot be called back: it may land whatever the
          // browser does, so only a listing offers Cancel.
          onCancel={pending.kind === "list" ? cancelRead : undefined}
        />
      ) : (
        suggestedSources.length > 0 && (
          <section className="space-y-2">
            <h3
              id={suggestedHeadingId}
              className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground"
            >
              {t("skills.import.source.suggested")}
            </h3>
            <ul
              role="list"
              aria-labelledby={suggestedHeadingId}
              className="grid gap-2.5 sm:grid-cols-2"
            >
              {suggestedSources.map((source) => (
                <SuggestedSourceCard
                  key={source.id}
                  source={source}
                  onBrowse={() => browse(source)}
                />
              ))}
            </ul>
          </section>
        )
      )}
    </ImportStepLayout>
  );
}

function ReadingRepository({
  repository,
  onCancel,
}: {
  repository: string;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const [readIsSlow, setReadIsSlow] = useState(false);

  useEffect(() => {
    const slowTimer = setTimeout(
      () => setReadIsSlow(true),
      SLOW_READ_NOTE_AFTER_MS,
    );
    return () => clearTimeout(slowTimer);
  }, []);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="status" className="min-w-0 space-y-0.5">
          <p className="break-words text-sm font-medium text-foreground">
            {t("skills.import.source.reading", { source: repository })}
          </p>
          {readIsSlow && (
            <p className="text-xs text-muted-foreground">
              {t("skills.import.source.slowNote")}
            </p>
          )}
        </div>
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        )}
      </div>
      <div aria-hidden className="space-y-2">
        <Skeleton className="h-[4.5rem] w-full" />
        <Skeleton className="h-[4.5rem] w-full" />
        <Skeleton className="h-[4.5rem] w-full" />
      </div>
    </section>
  );
}

function SuggestedSourceCard({
  source,
  onBrowse,
}: {
  source: SkillSource;
  onBrowse: () => void;
}) {
  const { t } = useTranslation();
  const nameId = useId();
  const includedSkillNames = (source.highlights ?? []).map(
    (skill) => skill.name,
  );
  const facts = [
    typeof source.skills_count === "number"
      ? t("skills.import.source.skillsCount", { count: source.skills_count })
      : null,
    source.ref ? t("skills.import.source.pinnedTo", { ref: source.ref }) : null,
  ].filter((fact) => fact !== null);

  return (
    <li className="group relative flex flex-col gap-2 rounded-[var(--radius-md)] border border-border/70 bg-[color:var(--color-surface-1)] p-3 transition-colors duration-200 focus-within:border-primary/40 hover:border-primary/40">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p
            id={nameId}
            className="break-words text-sm font-semibold text-foreground"
          >
            {source.name}
          </p>
          <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
            <span className="break-all font-mono">{source.source}</span>
            <span>{source.publisher}</span>
          </p>
        </div>
        {source.note && (
          // Above the Browse button's stretched hit area.
          <span className="relative z-10 -mr-1 -mt-1">
            <SourceNoteTooltip note={source.note} />
          </span>
        )}
      </div>

      <p className="line-clamp-2 text-sm text-muted-foreground">
        {source.description}
      </p>
      {includedSkillNames.length > 0 && (
        <p className="line-clamp-1 text-xs text-muted-foreground">
          {t("skills.import.source.includes", {
            names: includedSkillNames.join(", "),
          })}
        </p>
      )}

      <div className="mt-auto flex items-end justify-between gap-2 pt-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {(source.tags ?? []).slice(0, SOURCE_TAGS_SHOWN).map((tag) => (
            <Badge key={tag} variant="secondary" size="sm">
              {tag}
            </Badge>
          ))}
          {facts.map((fact) => (
            <span key={fact} className="text-xs text-muted-foreground">
              {fact}
            </span>
          ))}
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          // The whole card is the click target; the button is what says so.
          className="shrink-0 after:absolute after:inset-0 after:rounded-[var(--radius-md)]"
          // Every suggested source has one: the name says which.
          aria-describedby={nameId}
          onClick={onBrowse}
        >
          {t("skills.import.source.browse")}
        </Button>
      </div>
    </li>
  );
}
