// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { TemplateHelp } from "./TemplateHelp";
import { StatusLabel } from "@/components/signal";
import { cn } from "@/lib/utils";
import { ToolPicker } from "@/features/agents/components/pipeline-builder/ToolPicker";
import { useTemplateDraftContext } from "../hooks/TemplateDraftProvider";
import {
  NUMERIC_RAILS,
  ENUM_RAILS,
  applyRail,
  parseRailInput,
  ENUM_RAIL_NAMES,
  DECIMAL_RAILS,
  MODEL_TIERS,
  CUSTOM_MODEL,
  hasOffSwitch,
  readRailsDefaults,
  readTools,
  readDerivedRails,
  railValue,
} from "../lib/rails-catalog";

const INPUT_CLASS =
  "h-[36px] w-full rounded-[var(--radius-cap)] border border-control bg-card px-[10px] text-body text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:min-h-[44px]";

const SECTION_HEADING =
  "block border-b border-border pb-[8px] font-display text-section font-semibold tracking-[-0.005em] text-foreground";

const TEXT_ACTION =
  "inline-flex min-h-[30px] items-center rounded-sm text-small font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-[44px]";

const SELECT_CLASS = INPUT_CLASS;

/**
 * The rail's name labels its field; its help sits beside it. The help keeps
 * `data-tooltip-key`, which makes the wiring assertable without rendering the
 * panel (a hover the jsdom layout engine cannot drive).
 */
function RailLabel({
  rail,
  htmlFor,
  children,
}: {
  rail: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-[2px]">
      <label htmlFor={htmlFor} className="font-data text-figure text-foreground">
        {children}
      </label>
      <TemplateHelp
        i18nKey={`loopTemplates.rails.${rail}`}
        about={rail}
        testId={`loop-template-rail-tooltip-${rail}`}
      />
    </span>
  );
}

// The slug/templateRef props are the SHELL's routing identity: this tab no
// longer reads them (the draft store is the shell's), but every tab keeps the
// same call signature so the shell mounts them uniformly.
export function LoopTemplateRailsTab(_props: { slug: string; templateRef: string }) {
  const { t } = useTranslation();
  const draft = useTemplateDraftContext();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [jsonText, setJsonText] = useState<string | null>(null);
  const [jsonError, setJsonError] = useState(false);

  const content = draft.draft?.content;
  const rails = useMemo(() => readRailsDefaults(content), [content]);
  const tools = useMemo(() => readTools(content), [content]);
  const derived = useMemo(() => readDerivedRails(content), [content]);

  const setField = draft.setField;

  const setRail = useCallback(
    (rail: string, value: unknown) => {
      setField("content.rails_defaults", applyRail(rails, rail, value));
    },
    [rails, setField],
  );

  const setNumericRail = useCallback(
    (rail: string, raw: string) => {
      setRail(rail, parseRailInput(rail, raw));
    },
    [setRail],
  );

  const commitJson = useCallback(
    (text: string) => {
      setJsonText(text);
      if (text.trim() === "") {
        setJsonError(false);
        setField("content.derived_rails", {});
        return;
      }
      try {
        const parsed = JSON.parse(text);
        // A bare scalar parses fine but is not a rails map.
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          setJsonError(true);
          return;
        }
        setJsonError(false);
        setField("content.derived_rails", parsed);
      } catch {
        // Invalid JSON never reaches the draft — the last good value stands.
        setJsonError(true);
      }
    },
    [setField],
  );

  if (draft.isLoading || !draft.draft) {
    return (
      <Skeleton className="h-64 w-full" data-testid="loop-template-rails-loading" />
    );
  }

  const readOnly = draft.readOnly;
  const model = railValue(rails, "model");
  const isTierModel = (MODEL_TIERS as readonly string[]).includes(model);
  const offSwitchMissing = !hasOffSwitch(tools);

  return (
    <div className="flex flex-col gap-[28px]" data-testid="loop-template-rails-tab">
      {readOnly && (
        <p
          data-testid="loop-template-rails-readonly"
          className="text-small text-ink-2"
        >
          {t("loopTemplates.rails.readOnly")}
        </p>
      )}

      <section className="grid max-w-[48rem] gap-x-[24px] gap-y-[14px] sm:grid-cols-2">
        {NUMERIC_RAILS.map((rail) => (
          <div key={rail} className="grid gap-[6px]">
            <RailLabel rail={rail} htmlFor={`rail-${rail}`}>
              {rail}
            </RailLabel>
            <input
              id={`rail-${rail}`}
              data-testid={`loop-template-rail-${rail}`}
              type="number"
              className={INPUT_CLASS}
              disabled={readOnly}
              min={0}
              step={DECIMAL_RAILS.has(rail) ? 0.01 : 1}
              value={railValue(rails, rail)}
              onChange={(e) => setNumericRail(rail, e.target.value)}
            />
          </div>
        ))}

        {ENUM_RAIL_NAMES.map((rail) => (
          <div key={rail} className="grid gap-[6px]">
            <RailLabel rail={rail} htmlFor={`rail-${rail}`}>
              {rail}
            </RailLabel>
            <select
              id={`rail-${rail}`}
              data-testid={`loop-template-rail-${rail}`}
              className={SELECT_CLASS}
              disabled={readOnly}
              value={railValue(rails, rail)}
              onChange={(e) => setRail(rail, e.target.value)}
            >
              {(ENUM_RAILS[rail] as readonly string[]).map((option) => (
                <option key={option} value={option}>
                  {t(`loopTemplates.rails.values.${rail}.${option}`)}
                </option>
              ))}
            </select>
          </div>
        ))}

        <div className="grid gap-[6px]">
          <RailLabel rail="model" htmlFor="rail-model">
            model
          </RailLabel>
          <select
            id="rail-model"
            data-testid="loop-template-rail-model"
            className={SELECT_CLASS}
            disabled={readOnly}
            value={isTierModel ? model : CUSTOM_MODEL}
            onChange={(e) =>
              setRail(
                "model",
                e.target.value === CUSTOM_MODEL ? model : e.target.value,
              )
            }
          >
            {MODEL_TIERS.map((tier) => (
              <option key={tier} value={tier}>
                {tier}
              </option>
            ))}
            <option value={CUSTOM_MODEL}>
              {t("loopTemplates.rails.customModel")}
            </option>
          </select>
          {!isTierModel && (
            <input
              data-testid="loop-template-rail-model-custom"
              className={INPUT_CLASS}
              disabled={readOnly}
              value={model}
              aria-label={t("loopTemplates.rails.customModel")}
              onChange={(e) => setRail("model", e.target.value)}
            />
          )}
        </div>

        <div className="grid gap-[6px]">
          <RailLabel rail="provider" htmlFor="rail-provider">
            provider
          </RailLabel>
          <input
            id="rail-provider"
            data-testid="loop-template-rail-provider"
            className={INPUT_CLASS}
            disabled={readOnly}
            value={railValue(rails, "provider")}
            onChange={(e) => setRail("provider", e.target.value)}
          />
        </div>
      </section>

      <section className="grid justify-items-start gap-[10px]">
        <span className={cn(SECTION_HEADING, "w-full")}>
          {t("loopTemplates.rails.toolsLabel")}
        </span>
        {offSwitchMissing && (
          <p
            data-testid="loop-template-rails-off-switch-warning"
            className="text-small"
          >
            <StatusLabel kind="failure">{t("loopTemplates.rails.offSwitchWarning")}</StatusLabel>
          </p>
        )}
        {readOnly ? (
          <p className="font-data text-figure text-ink-2">
            {tools.length ? tools.join(", ") : t("loopTemplates.rails.noTools")}
          </p>
        ) : (
          <>
            <ToolPicker
              value={tools}
              onChange={(next) => setField("content.tools", next)}
            />
            <button
              type="button"
              data-testid="loop-template-rails-tools-clear"
              className={TEXT_ACTION}
              onClick={() => setField("content.tools", [])}
            >
              {t("loopTemplates.rails.clearTools")}
            </button>
          </>
        )}
      </section>

      <section className="grid justify-items-start gap-[10px]">
        <span className={cn(SECTION_HEADING, "w-full")}>
          {t("loopTemplates.rails.derivedLabel")}
        </span>
        <p
          data-testid="loop-template-derived-rails-summary"
          className="font-data text-figure text-ink-2"
        >
          {Object.keys(derived).length
            ? Object.keys(derived).join(", ")
            : t("loopTemplates.rails.derivedEmpty")}
        </p>
        {!readOnly && (
          <>
            <button
              type="button"
              data-testid="loop-template-derived-rails-toggle"
              aria-expanded={advancedOpen}
              className={TEXT_ACTION}
              onClick={() => {
                setJsonText(JSON.stringify(derived, null, 2));
                setAdvancedOpen((open) => !open);
              }}
            >
              {t("loopTemplates.rails.derivedAdvanced")}
            </button>
            {advancedOpen && (
              <div className="grid w-full max-w-[48rem] gap-[6px]">
                <textarea
                  data-testid="loop-template-derived-rails-json"
                  aria-label={t("loopTemplates.rails.derivedAdvanced")}
                  rows={6}
                  className="w-full rounded-[var(--radius-cap)] border border-control bg-card p-[10px] font-mono text-small text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={jsonText ?? JSON.stringify(derived, null, 2)}
                  onChange={(e) => commitJson(e.target.value)}
                />
                {jsonError && (
                  <p
                    data-testid="loop-template-derived-rails-error"
                    className="text-small"
                  >
                    <StatusLabel kind="failure">{t("loopTemplates.rails.derivedInvalid")}</StatusLabel>
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
