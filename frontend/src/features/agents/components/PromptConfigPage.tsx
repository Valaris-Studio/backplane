// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useMemo, useState } from "react";
import { Link, useMatch, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Plus } from "lucide-react";
import { HelpIcon } from "./pipeline-builder/HelpIcon";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/signal";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  RichTooltip,
  type RichTooltipCallout,
  type RichTooltipPanel,
  type RichTooltipRow,
} from "@/components/ui/rich-tooltip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCreatePromptConfig } from "../hooks/usePromptConfigs";
import { usePipelineConfig } from "../hooks/usePipelineConfig";
import { useRunnerBasePath } from "../hooks/useRunnerBasePath";
import { RolePromptsPanel } from "./prompts/RolePromptsPanel";
import { RoleName } from "./prompts/RoleName";

const FIELD_LABEL_TYPE = "text-fine font-semibold text-ink-2";

// Selection reads by weight plus a 3:1 boundary, never by a change of hue alone.
const ROLE_FILTER =
  "inline-flex h-[30px] items-center rounded-[var(--radius-cap)] px-[10px] text-[13px] transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px]";
const ROLE_FILTER_ON = "bg-surface-1 font-bold text-foreground ring-1 ring-inset ring-control";
const ROLE_FILTER_OFF = "font-medium text-ink-2 hover:bg-surface-1 hover:text-foreground";

export function PromptConfigPage() {
  const { slug = "" } = useParams();
  const { t } = useTranslation();
  const { overview, pipeline } = useRunnerBasePath();
  const createStageHelp = useMemo<RichTooltipPanel>(
    () => ({
      rows: t("ui.tooltips.prompts.createNewStage.rows", { returnObjects: true }) as RichTooltipRow[],
      callouts: t("ui.tooltips.prompts.createNewStage.callouts", {
        returnObjects: true,
      }) as RichTooltipCallout[],
    }),
    [t],
  );
  const inConsole = useMatch("/:slug/runner/*") !== null;
  const [searchParams, setSearchParams] = useSearchParams();
  const { roles: pipelineRoles } = usePipelineConfig(slug);
  const ROLES = ["all", ...pipelineRoles];

  const [activeRole, setActiveRole] = useState<string>("all");

  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newStageRole, setNewStageRole] = useState("");
  const [newStageName, setNewStageName] = useState("");
  const [newStageContent, setNewStageContent] = useState("");

  // Deep-link intent rides the param shape: role+stage prefills the
  // create-new-stage dialog (author a missing prompt); role-only just filters
  // the page to that role (edit an existing prompt from the pipeline canvas).
  // Clear params after applying so closing the dialog doesn't re-open it.
  useEffect(() => {
    const role = searchParams.get("role");
    const stage = searchParams.get("stage");
    if (!role) return;
    if (stage) {
      setNewStageRole(role);
      setNewStageName(stage);
      setCreateDialogOpen(true);
    } else {
      setActiveRole(role);
    }
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  const createConfig = useCreatePromptConfig(slug);

  const trimmedNewRole = newStageRole.trim();
  const trimmedNewStage = newStageName.trim();
  const trimmedNewContent = newStageContent.trim();
  const canSubmitNewStage =
    trimmedNewRole.length > 0 &&
    trimmedNewStage.length > 0 &&
    trimmedNewContent.length > 0;

  function resetNewStageForm() {
    setNewStageRole("");
    setNewStageName("");
    setNewStageContent("");
  }

  function handleCreateNewStage() {
    if (!canSubmitNewStage) return;
    const roleSlug = trimmedNewRole.toLowerCase();
    const stageSlug = trimmedNewStage.toLowerCase();
    createConfig.mutate(
      {
        name: trimmedNewStage,
        slug: `${roleSlug}-${stageSlug}`,
        team_role: trimmedNewRole,
        stage: trimmedNewStage,
        content: newStageContent,
      },
      {
        onSuccess: () => {
          toast.success(t("prompts.saved"));
          setCreateDialogOpen(false);
          resetNewStageForm();
        },
        onError: () => toast.error(t("prompts.saveError")),
      },
    );
  }

  const backToRunners = (
    <Link
      to={overview}
      className="inline-flex min-h-[30px] items-center gap-[6px] rounded-[var(--radius-cap)] text-small font-semibold text-ink-2 underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px]"
    >
      <ArrowLeft className="size-[14px]" aria-hidden />
      {t("agents.title")}
    </Link>
  );

  return (
    <div className="space-y-[var(--page-section-gap)]">
      {/* Inside the runner console this page is a section under the console's
          own title (one title per page); reached on its own it keeps a title. */}
      {inConsole ? (
        <SectionHeading as="h2" title={t("prompts.title")} actions={backToRunners} />
      ) : (
        <PageHeader title={t("prompts.title")} actions={backToRunners} />
      )}

      {/* Role filter + Create new stage */}
      <div className="flex flex-wrap items-center justify-between gap-x-[16px] gap-y-[10px]">
        <div className="flex flex-wrap items-center gap-[6px]">
          <div
            role="group"
            aria-label={t("prompts.roleFilterLabel")}
            className="flex flex-wrap gap-[2px]"
          >
            {ROLES.map((role) => (
              <button
                key={role}
                type="button"
                aria-pressed={activeRole === role}
                onClick={() => setActiveRole(role)}
                className={cn(ROLE_FILTER, activeRole === role ? ROLE_FILTER_ON : ROLE_FILTER_OFF)}
              >
                {role === "all" ? t("common.all") : <RoleName role={role} />}
              </button>
            ))}
          </div>
          {/* The help sits beside the filter, not around it: a tooltip trigger
              wrapping the filter buttons would nest controls inside a control. */}
          <RichTooltip i18nKey="prompts.rolesTabs" side="bottom">
            <HelpIcon topic={t("prompts.roleFilterLabel")} className="size-[14px]" />
          </RichTooltip>
        </div>
        <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[6px]">
          {/* The tip keeps the catalog's summary, rows and callouts but not its
              link: a link inside a tip cannot be reached by keyboard, so it
              sits on the page beside the button, the next Tab stop. */}
          <RichTooltip i18nKey="prompts.createNewStage" panel={createStageHelp} side="left">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setCreateDialogOpen(true)}
            >
              <Plus aria-hidden />
              {t("prompts.createNewStage")}
            </Button>
          </RichTooltip>
          <Link
            to={pipeline}
            className="inline-flex min-h-[30px] items-center rounded-[var(--radius-cap)] text-small font-semibold text-ink-2 underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px]"
          >
            {t("prompts.editPipelineLink")}
          </Link>
        </div>
      </div>

      {/* The per-stage rows and editor live in RolePromptsPanel. "all" stacks
          one section per pipeline role; a specific role renders one list. */}
      {activeRole === "all" ? (
        pipelineRoles.length === 0 ? (
          <p className="text-body text-ink-2">
            {t("prompts.noStagesForRole")}
          </p>
        ) : (
          <div className="flex flex-col gap-[var(--page-section-gap)]">
            {pipelineRoles.map((role) => (
              <section key={role} aria-labelledby={`prompts-role-${role}`}>
                <SectionHeading
                  as={inConsole ? "h3" : "h2"}
                  id={`prompts-role-${role}`}
                  title={<RoleName role={role} />}
                />
                <RolePromptsPanel slug={slug} role={role} />
              </section>
            ))}
          </div>
        )
      ) : (
        <RolePromptsPanel slug={slug} role={activeRole} />
      )}

      <Dialog
        open={createDialogOpen}
        onOpenChange={(open) => {
          setCreateDialogOpen(open);
          if (!open) resetNewStageForm();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("prompts.createNewStage")}</DialogTitle>
            <DialogDescription>
              {t("prompts.createNewStageHint")}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-[16px]">
            <div className="flex flex-col gap-[6px]">
              <label htmlFor="create-stage-role" className={FIELD_LABEL_TYPE}>
                {t("prompts.fields.role")}
              </label>
              <Input
                id="create-stage-role"
                data-testid="create-stage-role"
                value={newStageRole}
                onChange={(e) => setNewStageRole(e.target.value)}
                placeholder="security-auditor"
                autoFocus
              />
            </div>

            <div className="flex flex-col gap-[6px]">
              <label htmlFor="create-stage-stage" className={FIELD_LABEL_TYPE}>
                {t("prompts.fields.stage")}
              </label>
              <Input
                id="create-stage-stage"
                data-testid="create-stage-stage"
                className="font-mono"
                value={newStageName}
                onChange={(e) => setNewStageName(e.target.value)}
                placeholder="security_review"
              />
              <RichTooltip i18nKey="prompts.deepLinkHint" side="bottom">
                <p className="cursor-help text-small text-muted-foreground">
                  {t("prompts.fields.stageHint")}
                </p>
              </RichTooltip>
            </div>

            <div className="flex flex-col gap-[6px]">
              <label htmlFor="create-stage-content" className={FIELD_LABEL_TYPE}>
                {t("prompts.fields.content")}
              </label>
              <Textarea
                id="create-stage-content"
                data-testid="create-stage-content"
                value={newStageContent}
                onChange={(e) => setNewStageContent(e.target.value)}
                className="min-h-[200px] font-mono text-[13px] leading-[20px]"
                placeholder={t("prompts.contentPlaceholder")}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                setCreateDialogOpen(false);
                resetNewStageForm();
              }}
            >
              {t("common.cancel")}
            </Button>
            <Button
              data-testid="create-stage-submit"
              onClick={handleCreateNewStage}
              disabled={!canSubmitNewStage || createConfig.isPending}
            >
              {createConfig.isPending
                ? t("agents.saving")
                : t("common.create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
