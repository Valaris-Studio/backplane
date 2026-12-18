// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { CompletionContextWarning } from "@/features/kanban/components/CompletionContextWarning";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { RotateCcw, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { ExportButton } from "@/components/export/export-button";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { Figure, Lamp, RowList, StatusLabel } from "@/components/signal";
import { cn } from "@/lib/utils";
import {
  usePromptDefaults,
  usePromptConfigs,
  useCreatePromptConfig,
  useUpdatePromptConfig,
  useDeletePromptConfig,
} from "../../hooks/usePromptConfigs";
import { usePipelineConfig } from "../../hooks/usePipelineConfig";
import { getPromptWiringStatus } from "../../utils/promptWiringStatus";
import {
  declaredAliasesForStage,
  lintContextSourceWiring,
  CONTEXT_SOURCE_SNIPPET,
} from "../../utils/contextSourceWiring";
import { lookupPromptDescriptionKey } from "../../lib/promptDescriptionCatalog";
import type { PromptStageDefault, PromptConfig } from "../../api/prompts";
import { PromptText } from "./PromptText";
import { RoleName } from "./RoleName";

interface RolePromptsPanelProps {
  slug: string;
  // A SINGLE pipeline role (e.g. "reviewer"), never "all" — the page owns the
  // role-filter strip and fans this panel out per role for the "all" view.
  role: string;
}

const FIELD_LABEL_TYPE = "text-fine font-semibold text-ink-2";
const TOKEN_CHIP =
  "inline-flex min-h-[24px] items-center gap-[6px] rounded-[var(--radius-cap)] border border-border px-[6px] font-mono text-fine text-foreground";
const INSERT_CHIP = cn(
  TOKEN_CHIP,
  "border-control transition-colors duration-150 hover:bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px]",
);

// Per-stage prompt list + inline editor for ONE pipeline role. The single
// source of truth for the prompt-editor behavior (expand / edit / save / reset,
// wiring + context-source badges, live lint). PromptConfigPage composes this;
// the page keeps the header, role tabs, and create-new-stage dialog.
export function RolePromptsPanel({ slug, role }: RolePromptsPanelProps) {
  const { t } = useTranslation();
  const { pipelineConfig } = usePipelineConfig(slug);

  const [expandedSlug, setExpandedSlug] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editingSlug, setEditingSlug] = useState<string | null>(null);

  const { data: defaults, isLoading: loadingDefaults } = usePromptDefaults(
    slug,
    role,
  );
  const { data: configs, isLoading: loadingConfigs } = usePromptConfigs(
    slug,
    role,
  );

  const createConfig = useCreatePromptConfig(slug);
  const updateConfig = useUpdatePromptConfig(slug);
  const deleteConfig = useDeletePromptConfig(slug);

  function getOverride(stageSlug: string): PromptConfig | undefined {
    return configs?.find((c) => c.slug === stageSlug);
  }

  function handleToggle(stage: PromptStageDefault) {
    if (expandedSlug === stage.slug) {
      setExpandedSlug(null);
      setEditingSlug(null);
    } else {
      setExpandedSlug(stage.slug);
      setEditingSlug(null);
    }
  }

  function handleStartEdit(stage: PromptStageDefault) {
    const override = getOverride(stage.slug);
    setEditContent(override?.content ?? stage.default_content);
    setEditingSlug(stage.slug);
  }

  function handleSave(stage: PromptStageDefault) {
    const override = getOverride(stage.slug);

    if (override) {
      updateConfig.mutate(
        { configId: override.id, data: { content: editContent } },
        {
          onSuccess: () => {
            toast.success(t("prompts.saved"));
            setEditingSlug(null);
          },
          onError: () => toast.error(t("prompts.saveError")),
        },
      );
    } else {
      createConfig.mutate(
        {
          name: stage.stage,
          slug: stage.slug,
          team_role: stage.role,
          stage: stage.stage,
          content: editContent,
        },
        {
          onSuccess: () => {
            toast.success(t("prompts.saved"));
            setEditingSlug(null);
          },
          onError: () => toast.error(t("prompts.saveError")),
        },
      );
    }
  }

  function handleReset(stageSlug: string) {
    const override = getOverride(stageSlug);
    if (override) {
      deleteConfig.mutate(override.id, {
        onSuccess: () => {
          toast.success(t("prompts.resetSuccess"));
          setEditingSlug(null);
        },
        onError: () => toast.error(t("prompts.resetError")),
      });
    }
  }

  const isLoading = loadingDefaults || loadingConfigs;
  const saving = createConfig.isPending || updateConfig.isPending;

  if (isLoading) {
    return (
      <div className="flex flex-col gap-[6px]" aria-busy="true" data-testid="role-prompts-loading">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-[52px] rounded-[var(--radius-cap)]" />
        ))}
      </div>
    );
  }

  if (!defaults || defaults.length === 0) {
    return (
      <p data-testid="role-prompts-empty" className="py-[12px] text-body text-ink-2">
        {t("prompts.noStagesForRole")}
      </p>
    );
  }

  return (
    <RowList>
      {defaults.map((stage) => {
        const descriptionKey = lookupPromptDescriptionKey(stage.slug);
        const description = descriptionKey
          ? t(descriptionKey)
          : stage.description;
        const override = getOverride(stage.slug);
        const isExpanded = expandedSlug === stage.slug;
        const isEditing = editingSlug === stage.slug;
        const detailId = `prompt-stage-${stage.slug}`;
        const wiring = getPromptWiringStatus(
          { team_role: stage.role, stage: stage.stage },
          pipelineConfig,
        );
        const declaredAliases = declaredAliasesForStage(
          pipelineConfig,
          stage.role,
          stage.stage,
        );
        // Live wiring lint against the in-progress edit buffer (or the saved
        // override when not editing) — backend stays authoritative.
        const lintContent = isEditing ? editContent : override?.content ?? "";
        const wiringWarnings =
          isEditing || override
            ? lintContextSourceWiring(declaredAliases, lintContent)
            : [];

        return (
          <li key={stage.slug} className="border-b border-border">
            {/* The toggle is the row's main target; the facts beside it carry
                their own tooltip triggers, so they must never sit inside it. */}
            <div className="grid grid-cols-1 items-center gap-x-[20px] gap-y-[2px] sm:grid-cols-[minmax(0,1fr)_auto]">
              <button
                type="button"
                className="flex min-h-[52px] min-w-0 items-start gap-[10px] rounded-[var(--radius-cap)] py-[10px] text-left transition-colors duration-150 hover:bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                aria-expanded={isExpanded}
                aria-controls={isExpanded ? detailId : undefined}
                onClick={() => handleToggle(stage)}
              >
                <ChevronRight
                  aria-hidden
                  className={cn(
                    "mt-[2px] size-[16px] shrink-0 text-ink-2 motion-safe:transition-transform motion-safe:duration-150",
                    isExpanded && "rotate-90",
                  )}
                />
                <span className="flex min-w-0 flex-col gap-[2px]">
                  <span className="text-row font-semibold text-foreground">{stage.stage}</span>
                  {description ? (
                    <span className="text-small text-ink-2">{description}</span>
                  ) : null}
                </span>
              </button>

              <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[4px] pb-[10px] pl-[26px] text-small sm:justify-end sm:pb-0 sm:pl-0">
                <span className="text-ink-2">
                  <RoleName role={stage.role} />
                </span>
                <RichTooltip i18nKey="prompts.stageList" side="top">
                  {override ? (
                    <span className="font-semibold text-foreground">
                      {t("prompts.custom")}{" "}
                      <Figure className="text-figure">
                        {t("prompts.versionNumber", { version: override.version })}
                      </Figure>
                    </span>
                  ) : (
                    <span className="text-ink-2">{t("prompts.default")}</span>
                  )}
                </RichTooltip>
                {wiring.wired ? (
                  <RichTooltip i18nKey="prompts.wiredBadge" side="top">
                    <span
                      title={t("prompts.wiredInto.tooltip", {
                        stages: wiring.stages
                          .map((s) => `${s.role}.${s.stage}`)
                          .join(", "),
                      })}
                      data-testid={`prompt-wired-${stage.slug}`}
                    >
                      <StatusLabel kind="done">{t("prompts.wiredInto.badge")}</StatusLabel>
                    </span>
                  </RichTooltip>
                ) : (
                  <RichTooltip i18nKey="prompts.orphanBadge" side="top">
                    <span
                      title={t("prompts.orphan.tooltip")}
                      data-testid={`prompt-orphan-${stage.slug}`}
                    >
                      <StatusLabel kind="idle">{t("prompts.orphan.badge")}</StatusLabel>
                    </span>
                  </RichTooltip>
                )}
              </div>
            </div>

            {isExpanded && (
              <div id={detailId} className="flex flex-col gap-[14px] pb-[18px] pl-[26px]">
                <div className="flex flex-wrap items-center gap-[6px]">
                  <RichTooltip i18nKey="prompts.templateVariables" side="top">
                    <span className={FIELD_LABEL_TYPE}>{t("prompts.variables")}</span>
                  </RichTooltip>
                  {stage.template_variables.map((v) =>
                    isEditing ? (
                      <button
                        key={v}
                        type="button"
                        className={INSERT_CHIP}
                        onClick={() => setEditContent((prev) => prev + `{{.${v}}}`)}
                      >
                        <span className="sr-only">{t("prompts.insert")} </span>
                        <code>
                          {"{{."}
                          {v}
                          {"}}"}
                        </code>
                      </button>
                    ) : (
                      <code key={v} className={TOKEN_CHIP}>
                        {"{{."}
                        {v}
                        {"}}"}
                      </code>
                    ),
                  )}
                </div>

                {/* Context sources — declared on this stage's pipeline config;
                    insert the index form, not {{.Var}}. Used or not reads by
                    the lamp's shape and in words, not by hue alone. */}
                {declaredAliases.length > 0 && (
                  <div className="flex flex-wrap items-center gap-[6px]">
                    <RichTooltip i18nKey="prompts.contextSources" side="top">
                      <span className={FIELD_LABEL_TYPE}>{t("prompts.contextSourcesLabel")}</span>
                    </RichTooltip>
                    {declaredAliases.map((alias) => {
                      const referenced = lintContent.includes(`"${alias}"`);
                      const content = (
                        <>
                          <Lamp kind={referenced ? "done" : "waiting"} />
                          <code>{alias}</code>
                          <span className="sr-only">
                            {", "}
                            {referenced ? t("prompts.contextSourceUsed") : t("prompts.contextSourceUnused")}
                          </span>
                        </>
                      );
                      return isEditing ? (
                        <button
                          key={alias}
                          type="button"
                          title={CONTEXT_SOURCE_SNIPPET(alias)}
                          data-testid={`context-source-chip-${alias}`}
                          className={INSERT_CHIP}
                          onClick={() =>
                            setEditContent((prev) => prev + CONTEXT_SOURCE_SNIPPET(alias))
                          }
                        >
                          <span className="sr-only">{t("prompts.insert")} </span>
                          {content}
                        </button>
                      ) : (
                        <span
                          key={alias}
                          title={CONTEXT_SOURCE_SNIPPET(alias)}
                          data-testid={`context-source-chip-${alias}`}
                          className={TOKEN_CHIP}
                        >
                          {content}
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* Live wiring warnings (waiting on the person, non-blocking) */}
                {wiringWarnings.length > 0 && (
                  <div role="status" data-testid={`context-source-warnings-${stage.slug}`}>
                    <ul role="list" className="flex flex-col gap-[4px] text-small text-ink-2">
                      {wiringWarnings.map((w, i) => (
                        <li key={`${w.code}-${i}`} className="flex items-start gap-[8px]">
                          <Lamp kind="waiting" className="mt-[4px]" />
                          <span>{w.message}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {override && !isEditing ? (
                  <div className="flex flex-col gap-[10px]">
                    <PromptReading stage={stage.stage} content={override.content} />
                    <div className="flex flex-wrap gap-[8px]">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleStartEdit(stage)}
                      >
                        {t("common.edit")}
                      </Button>
                      <ExportButton
                        endpoint={`/workspaces/${slug}/prompt-configs/${override.id}/export`}
                        defaultFilename={`${override.slug}.valaris.prompt_config.json`}
                        entityLabel={t("export.entity.promptConfig")}
                      />
                      <RichTooltip i18nKey="prompts.resetButton" side="top">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleReset(stage.slug)}
                          disabled={deleteConfig.isPending}
                        >
                          <RotateCcw aria-hidden />
                          {t("prompts.resetToDefault")}
                        </Button>
                      </RichTooltip>
                    </div>
                  </div>
                ) : !override && !isEditing ? (
                  <div className="flex flex-col gap-[10px]">
                    <p className="text-small text-ink-2">{t("prompts.noOverrideHint")}</p>
                    <PromptReading stage={stage.stage} content={stage.default_content} />
                    <RichTooltip i18nKey="prompts.createOverride" side="top">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleStartEdit(stage)}
                      >
                        {t("prompts.createOverride")}
                      </Button>
                    </RichTooltip>
                  </div>
                ) : (
                  <div className="flex flex-col gap-[10px]">
                    <RichTooltip i18nKey="prompts.editor" side="top">
                      <Textarea
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        rows={12}
                        className="min-h-[200px] font-mono text-[13px] leading-[20px]"
                        placeholder={t("prompts.contentPlaceholder")}
                        autoFocus
                      />
                    </RichTooltip>
                    <CompletionContextWarning slug={slug} sourceKind={override ? "prompt" : "configuration"} sourceId={override?.id} />
                    <div className="flex flex-wrap gap-[8px]">
                      <RichTooltip i18nKey="prompts.saveButton" side="top">
                        <Button
                          size="sm"
                          onClick={() => handleSave(stage)}
                          disabled={saving || !editContent.trim()}
                        >
                          {saving ? t("agents.saving") : t("common.save")}
                        </Button>
                      </RichTooltip>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingSlug(null)}
                      >
                        {t("common.cancel")}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </li>
        );
      })}
    </RowList>
  );
}

// The prompt as written, on the reading page. Long prompts scroll inside it, so
// the region takes focus and a name, which keeps it scrollable from the keyboard.
function PromptReading({ stage, content }: { stage: string; content: string }) {
  const { t } = useTranslation();
  return (
    <div
      role="region"
      tabIndex={0}
      aria-label={t("prompts.promptTextLabel", { stage })}
      className="max-h-[28rem] overflow-y-auto rounded-[var(--radius-cap)] border border-paper-rule bg-paper px-[20px] py-[16px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <PromptText content={content} />
    </div>
  );
}
