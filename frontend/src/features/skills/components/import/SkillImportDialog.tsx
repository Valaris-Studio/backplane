// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { WizardSteps } from "@/components/ui/wizard-steps";
import type { SkillImportLimits, SkillImportRequest } from "@/types/skill";
import { useSkillSources } from "../../api/use-skill-import";
import { useSkills } from "../../api/use-skills";
import { useCanWriteSkills } from "../../hooks/use-can-write-skills";
import { describeImportFailure } from "./import-failure";
import { importSourceText } from "./import-source";
import { ImportStepLayout } from "./ImportStepLayout";
import { ImportStepPick } from "./ImportStepPick";
import { ImportStepReview } from "./ImportStepReview";
import { ImportStepSource } from "./ImportStepSource";
import { useSkillImportFlow, type ImportStep } from "./use-skill-import-flow";

interface SkillImportDialogProps {
  workspaceSlug: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fills the paste box. Nothing is listed until the person asks; a request
   * with a `path` is imported as the dialog opens. */
  initialSource?: SkillImportRequest | null;
  /** The skill a finished import should leave selected. */
  onImported?: (skillSlug: string) => void;
}

const STEP_ORDER: ImportStep[] = ["source", "pick", "review"];
const DEFAULT_WIDTH_PX = 768;
const MIN_WIDTH_PX = 560;

// The backend's limits, for a backend that does not report them yet.
const FALLBACK_LIMITS: SkillImportLimits = {
  max_files: 128,
  max_bundle_bytes: 8 * 1024 * 1024,
  max_file_bytes: 512 * 1024,
};

export function SkillImportDialog(props: SkillImportDialogProps) {
  // Each opening is its own session: what was typed, listed or refused last
  // time must not be there when the dialog opens again. Counted during
  // render, so the first frame of a reopening is already the fresh session.
  const [openingCount, setOpeningCount] = useState(props.open ? 1 : 0);
  const [wasOpen, setWasOpen] = useState(props.open);
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) setOpeningCount((count) => count + 1);
  }

  if (openingCount === 0) return null;
  return <SkillImportSession key={openingCount} {...props} />;
}

function SkillImportSession({
  workspaceSlug,
  open,
  onOpenChange,
  initialSource,
  onImported,
}: SkillImportDialogProps) {
  const { t, i18n } = useTranslation();
  const flow = useSkillImportFlow(workspaceSlug);
  const sourcesQuery = useSkillSources(workspaceSlug);
  const skillsQuery = useSkills(workspaceSlug);
  const { canWriteSkills, isLoading: rightsLoading } =
    useCanWriteSkills(workspaceSlug);
  const mayPublish = rightsLoading ? null : canWriteSkills;

  const [sourceText, setSourceText] = useState(() =>
    initialSource?.source
      ? importSourceText(initialSource.source, initialSource.ref)
      : "",
  );
  const hasLeftSourceStep = useRef(false);
  if (flow.step !== "source") hasLeftSourceStep.current = true;
  const closed = useRef(false);

  // A request that names a skill folder is a whole import ("Get update as
  // draft"): it is sent as the dialog opens, and lands on the review. Sent
  // once per opening, however often the effect runs.
  const sentNamedImport = useRef(false);
  useEffect(() => {
    if (sentNamedImport.current || initialSource?.path === undefined) return;
    sentNamedImport.current = true;
    const { source, ref, path, exclude } = initialSource;
    void flow.start({
      kind: "import",
      source,
      ref,
      repository: source,
      refName: ref,
      path,
      exclude,
      // A skill at the repository root (".") goes by the repository's name.
      skillName: (path === "." ? source : path).split("/").at(-1) ?? path,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one send per opening
  }, []);

  const workspaceSkills = useMemo(
    () => skillsQuery.data?.skills ?? [],
    [skillsQuery.data],
  );
  const failureView = flow.failure
    ? describeImportFailure(flow.failure, t, i18n)
    : null;
  const landedReceipt = flow.landed?.receipt ?? null;

  function close() {
    if (closed.current) return;
    closed.current = true;
    // An answer still on its way must not move a dialog that is going away.
    flow.abandonPending();
    onOpenChange(false);
  }

  function openSkillAndClose() {
    if (closed.current || !landedReceipt) return;
    onImported?.(landedReceipt.skill.slug);
    close();
  }

  function keepDraftAndClose() {
    if (closed.current) return;
    toast.success(
      t(
        mayPublish === false
          ? "skills.import.review.keptNoRights"
          : "skills.import.review.kept",
      ),
    );
    openSkillAndClose();
  }

  // The draft exists on the server by the time the review shows, so leaving
  // the review by any door keeps it, and says so.
  function dismiss() {
    const draftLanded =
      flow.step === "review" &&
      landedReceipt !== null &&
      landedReceipt.status !== "unchanged";
    if (draftLanded) keepDraftAndClose();
    else close();
  }

  const stepLabels = STEP_ORDER.map((step) => ({
    id: step,
    label: t("skills.import.steps." + step),
  }));

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) dismiss();
      }}
    >
      <DialogContent
        resizable
        resizeStorageKey="skill-import"
        defaultWidth={DEFAULT_WIDTH_PX}
        minWidth={MIN_WIDTH_PX}
        // A column whose middle scrolls, so the step's actions stay in view
        // under a long list. Below `sm` it takes the whole screen.
        className="flex flex-col gap-4 overflow-hidden sm:max-w-3xl max-sm:-m-2 max-sm:h-dvh max-sm:max-h-none max-sm:w-screen max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
      >
        <DialogHeader className="shrink-0 gap-2.5 pr-8 text-left">
          <DialogTitle>{t("skills.import.title")}</DialogTitle>
          <WizardSteps
            steps={stepLabels}
            currentIndex={STEP_ORDER.indexOf(flow.step)}
            aria-label={t("skills.import.stepsLabel")}
          />
        </DialogHeader>

        {failureView?.kind === "blocked" ? (
          <ImportStepLayout
            footer={
              <DialogFooter>
                <Button type="button" onClick={close}>
                  {t("common.close")}
                </Button>
              </DialogFooter>
            }
          >
            <p role="alert" className="text-body leading-6 text-foreground">
              {failureView.message}
            </p>
          </ImportStepLayout>
        ) : flow.step === "review" && flow.landed ? (
          <ImportStepReview
            workspaceSlug={workspaceSlug}
            landed={flow.landed}
            publishedVersion={
              workspaceSkills.find(
                (skill) => skill.slug === flow.landed?.receipt.skill.slug,
              )?.latest_published_version ?? null
            }
            mayPublish={mayPublish}
            onKeepDraft={keepDraftAndClose}
            onOpenSkill={openSkillAndClose}
            onDiscarded={close}
          />
        ) : flow.step === "pick" && flow.listing ? (
          <ImportStepPick
            // A fresh listing starts with nothing picked and no filter.
            key={flow.listing.sequence}
            listing={flow.listing}
            workspaceSkills={workspaceSkills}
            limits={sourcesQuery.data?.limits ?? FALLBACK_LIMITS}
            pending={flow.pending}
            failure={flow.failure}
            failureView={failureView}
            mayPublish={mayPublish}
            onStart={(request) => void flow.start(request)}
            onRetry={flow.retry}
            onClearFailure={flow.clearFailure}
            onBack={flow.backToSource}
          />
        ) : (
          <ImportStepSource
            sourceText={sourceText}
            onSourceTextChange={setSourceText}
            suggestedSources={
              sourcesQuery.data?.import_enabled
                ? (sourcesQuery.data.sources ?? [])
                : []
            }
            pending={flow.pending}
            failure={flow.failure}
            failureView={failureView}
            focusSourceOnMount={hasLeftSourceStep.current}
            onStart={(request) => void flow.start(request)}
            onRetry={flow.retry}
            onCancelPending={flow.abandonPending}
            onClearFailure={flow.clearFailure}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
