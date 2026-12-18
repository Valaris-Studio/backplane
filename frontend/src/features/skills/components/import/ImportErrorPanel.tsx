// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SLUG_PATTERN } from "../guide/prompt-values";
import type { ImportFailureView } from "./import-failure";
import { ImportLeaveOutPanel } from "./ImportLeaveOutPanel";
import { cautionStripClassName } from "./ImportStepLayout";
import type {
  ImportFailure,
  ImportRequest,
  SkillImportRequest,
} from "./use-skill-import-flow";

const COUNTDOWN_TICK_MS = 250;
// Past this a ticking number is noise: the message already names the time.
const LONGEST_COUNTDOWN_SECONDS = 120;

interface ImportErrorPanelProps {
  failure: ImportFailure;
  view: Exclude<ImportFailureView, { kind: "blocked" }>;
  /** A request is in flight: every way forward waits for it. */
  busy: boolean;
  onRetry: () => void;
  onStart: (request: ImportRequest) => void;
}

/** A refused listing or import, with the way forward the refusal allows. */
export function ImportErrorPanel({
  failure,
  view,
  busy,
  onRetry,
  onStart,
}: ImportErrorPanelProps) {
  const { t } = useTranslation();
  const { request } = failure;

  // The pick may be scrolled out of view by the time its refusal shows.
  const refusedSkillName =
    request.kind === "import" ? request.skillName : null;

  function importAgain(changes: Partial<SkillImportRequest>) {
    if (request.kind === "import") onStart({ ...request, ...changes });
  }

  const alreadyLeftOut =
    (request.kind === "import" ? request.exclude : undefined) ?? [];

  function leaveOut(paths: string[]) {
    // The server may ask more than once: every round's files stay out.
    importAgain({ exclude: [...new Set([...alreadyLeftOut, ...paths])] });
  }

  function continueWithout(gonePaths: string[]) {
    const stillThere = alreadyLeftOut.filter((path) => !gonePaths.includes(path));
    importAgain({ exclude: stillThere.length > 0 ? stillThere : undefined });
  }

  return (
    <div>
      {view.kind === "over-limit" || view.kind === "unimportable-paths" ? (
        <ImportLeaveOutPanel
          // Each refusal is a new list: nothing ticked carries over.
          key={failure.failedAt}
          skillName={refusedSkillName}
          view={view}
          disabled={busy}
          onLeaveOut={leaveOut}
        />
      ) : view.kind === "exclude-gone" ? (
        <section className={`${cautionStripClassName} space-y-2`}>
          <p role="alert">{view.message}</p>
          <ul className="max-h-40 space-y-1 overflow-y-auto">
            {view.unmatched.map((path) => (
              <li key={path} className="break-all font-mono text-xs">
                {path}
              </li>
            ))}
          </ul>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => continueWithout(view.unmatched)}
          >
            {t("skills.import.errors.continueImport")}
          </Button>
        </section>
      ) : view.kind === "slug" ? (
        <SlugForm
          // A second refusal brings a new suggestion: start from it.
          key={failure.failedAt}
          skillName={refusedSkillName}
          message={view.message}
          suggestedSlug={view.suggestedSlug}
          disabled={busy}
          onImportAs={(slug) => importAgain({ slug })}
        />
      ) : view.kind === "moved" ? (
        <div role="status" className={`${cautionStripClassName} space-y-2`}>
          <p>{view.message}</p>
          {view.candidatePaths.length > 0 && (
            <>
              <p>{t("skills.import.errors.didYouMean")}</p>
              <ul className="flex flex-wrap gap-1.5">
                {view.candidatePaths.map((path) => (
                  <li key={path}>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-auto min-h-8 whitespace-normal break-all py-1 text-left font-mono"
                      disabled={busy}
                      onClick={() =>
                        importAgain({
                          path,
                          skillName: path.split("/").at(-1) ?? path,
                        })
                      }
                    >
                      {path}
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              onStart({
                kind: "list",
                source: request.source,
                ref: request.ref,
                repository: request.repository,
                refName: request.refName,
              })
            }
          >
            {t("skills.import.errors.listAgain")}
          </Button>
        </div>
      ) : (
        <div
          className={`${cautionStripClassName} flex flex-wrap items-center justify-between gap-x-4 gap-y-2`}
        >
          {/* Only the sentence is live: a ticking countdown inside would be
              read out every second. */}
          <p role="status" className="min-w-0 break-words">
            {view.message}
          </p>
          {view.kind === "notice" && view.retryFrom !== "never" && (
            <RetryButton
              retryFrom={view.retryFrom}
              disabled={busy}
              onRetry={onRetry}
            />
          )}
        </div>
      )}
    </div>
  );
}

function RetryButton({
  retryFrom,
  disabled,
  onRetry,
}: {
  retryFrom: number;
  disabled: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  const waiting = now < retryFrom;

  useEffect(() => {
    if (!waiting) return;
    const tick = setInterval(() => setNow(Date.now()), COUNTDOWN_TICK_MS);
    return () => clearInterval(tick);
  }, [waiting]);

  const secondsLeft = Math.ceil((retryFrom - now) / 1000);

  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="shrink-0 tabular-nums"
      disabled={disabled || waiting}
      onClick={onRetry}
    >
      {waiting && secondsLeft <= LONGEST_COUNTDOWN_SECONDS
        ? t("skills.import.errors.tryAgainIn", { seconds: secondsLeft })
        : t("skills.import.errors.tryAgain")}
    </Button>
  );
}

function SlugForm({
  skillName,
  message,
  suggestedSlug,
  disabled,
  onImportAs,
}: {
  skillName: string | null;
  message: string;
  suggestedSlug: string;
  disabled: boolean;
  onImportAs: (slug: string) => void;
}) {
  const { t } = useTranslation();
  const [slug, setSlug] = useState(suggestedSlug);
  const slugInputId = useId();
  const refusalId = useId();
  const slugHintId = useId();
  const slugIsValid = SLUG_PATTERN.test(slug);

  return (
    <form
      className="space-y-3 rounded-[var(--radius-md)] border border-border/70 bg-[color:var(--color-surface-1)] p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (slugIsValid && !disabled) onImportAs(slug);
      }}
    >
      <div className="space-y-1">
        {skillName && (
          <p className="break-all font-mono text-xs font-semibold text-foreground">
            {skillName}
          </p>
        )}
        <p id={refusalId} className="text-body text-foreground">
          {message}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <label
            htmlFor={slugInputId}
            className="text-xs font-medium text-muted-foreground"
          >
            {t("skills.import.errors.slugLabel")}
          </label>
          <Input
            id={slugInputId}
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            // Focus lands here, so this is how the refusal is heard.
            aria-describedby={`${refusalId} ${slugHintId}`}
            aria-invalid={slug !== "" && !slugIsValid ? true : undefined}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            className="font-mono aria-[invalid=true]:border-destructive/70"
          />
        </div>
        <Button type="submit" disabled={disabled || !slugIsValid}>
          {slugIsValid
            ? t("skills.import.errors.importAs", { slug })
            : t("skills.import.errors.importWithSlug")}
        </Button>
      </div>
      <p id={slugHintId} className="text-xs text-muted-foreground">
        {t("skills.import.errors.slugHint")}
      </p>
    </form>
  );
}
