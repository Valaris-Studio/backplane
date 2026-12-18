// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { ChevronDown, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Notice } from "@/features/auth/components/Notice";
import { useSkillCatalog } from "@/features/skills/api/use-skills";
import { getServerSurface } from "@/pages/documentation/mcp-reference/data";
import { cn } from "@/lib/utils";
import type { SkillCatalogEntry } from "@/types/skill";
import {
  composeAgentMessage,
  composeMcpServersJson,
  GIT_INSTALL_COMMAND,
  GITHUB_URL,
  PYPI_URL,
  toolsetsForIntent,
  type ConnectionPreset,
} from "../agent-handoff";
import { CopyableBlock } from "./CopyableBlock";

export function StepConnect({
  origin,
  apiKey,
  recommendedVersion,
  intent,
  onIntentChange,
  onNext,
  onBack,
}: {
  origin: string;
  apiKey: string | null;
  recommendedVersion: string | null;
  intent: ConnectionPreset;
  onIntentChange: (intent: ConnectionPreset) => void;
  onNext: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const { slug } = useParams();
  // The advanced panel stays conditionally MOUNTED (not hidden) because its
  // JSON block can hold the raw API key: out of the DOM until asked for.
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const agentMessage = composeAgentMessage({ origin, apiKey, intent, recommendedVersion });

  return (
    <div className="space-y-5" data-testid="wizard-step-connect">
      <p className="text-body text-ink-2">{t("mcpOnboarding.connectIntro")}</p>

      <IntentPicker intent={intent} onChange={onIntentChange} />

      <CopyableBlock
        label={t("mcpOnboarding.connectMessageLabel")}
        value={agentMessage}
        copyLabel={t("a11y.mcpOnboarding.copyAgentMessage")}
        testid="wizard-agent-message"
      />

      {apiKey === null ? (
        <Notice kind="waiting" testId="wizard-key-substitute-hint" className="text-body">
          {t("mcpOnboarding.connectSubstituteHint")}
        </Notice>
      ) : null}

      <div className="border-y border-border">
        <button
          type="button"
          onClick={() => setAdvancedOpen((open) => !open)}
          aria-expanded={advancedOpen}
          data-testid="wizard-advanced-toggle"
          className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-sm text-body font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("mcpOnboarding.connectAdvanced")}
          <ChevronDown
            className={cn(
              "size-4 text-muted-foreground transition-transform duration-200 ease-out-expo",
              advancedOpen && "rotate-180",
            )}
            aria-hidden
          />
        </button>

        {advancedOpen ? (
          <div className="space-y-5 border-t border-border pt-3.5 pb-4">
            <p className="text-body text-ink-2">{t("mcpOnboarding.connectAdvancedIntro")}</p>

            {slug ? <SkillsThatFit slug={slug} intent={intent} /> : null}

            <CopyableBlock
              label={t("mcpOnboarding.connectJsonLabel")}
              value={composeMcpServersJson({ origin, apiKey, intent, recommendedVersion })}
              copyLabel={t("a11y.mcpOnboarding.copyJson")}
              testid="wizard-mcp-json"
            />

            <div>
              <h4 className="border-b border-border pb-1 text-small font-semibold text-ink-2">
                {t("mcpOnboarding.connectEnvHeading")}
              </h4>
              <dl data-testid="wizard-env-vars">
                <EnvVar
                  name="VALARIS_API_URL"
                  required
                  description={t("mcpOnboarding.connectEnvApiUrl")}
                />
                <EnvVar
                  name="VALARIS_API_KEY"
                  required
                  description={t("mcpOnboarding.connectEnvApiKey")}
                />
                <EnvVar
                  name="VALARIS_AGENT_EMAIL"
                  description={t("mcpOnboarding.connectEnvAgentEmail")}
                />
                <EnvVar
                  name="VALARIS_MCP_TOOLSETS"
                  description={t("mcpOnboarding.connectEnvToolsets")}
                />
              </dl>
            </div>

            <div>
              <CopyableBlock
                label={t("mcpOnboarding.connectGitInstallLabel")}
                value={GIT_INSTALL_COMMAND}
                copyLabel={t("a11y.mcpOnboarding.copyGitInstall")}
                testid="wizard-git-install"
              />
              <p className="mt-2 text-small text-muted-foreground">
                {t("mcpOnboarding.connectGitInstallHint")}
              </p>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-2">
              <PackageLink
                href={PYPI_URL}
                testid="wizard-pypi-link"
                label={t("mcpOnboarding.connectPypi")}
              />
              <PackageLink
                href={GITHUB_URL}
                testid="wizard-github-link"
                label={t("mcpOnboarding.connectGithub")}
              />
            </div>
          </div>
        ) : null}
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onBack} data-testid="wizard-back">
          {t("mcpOnboarding.back")}
        </Button>
        <Button onClick={onNext} data-testid="wizard-next">
          {t("mcpOnboarding.next")}
        </Button>
      </DialogFooter>
    </div>
  );
}

const TEXT_LINK =
  "rounded-sm text-body font-medium text-foreground underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const INTENT_TILES: ReadonlyArray<{
  intent: ConnectionPreset;
  titleKey: string;
  bodyKey: string;
}> = [
  {
    intent: "interactive",
    titleKey: "mcpOnboarding.connectIntentInteractive",
    bodyKey: "mcpOnboarding.connectIntentInteractiveBody",
  },
  {
    intent: "loops",
    titleKey: "mcpOnboarding.connectIntentRunner",
    bodyKey: "mcpOnboarding.connectIntentRunnerBody",
  },
  {
    intent: "everything",
    titleKey: "mcpOnboarding.connectIntentEverything",
    bodyKey: "mcpOnboarding.connectIntentEverythingBody",
  },
];

// Native radios (same shape as TemplateBindStep's variant picker) so the rows
// are keyboard-navigable without a custom roving-tabindex implementation. The
// choice shows by fill, control boundary and weight, not by hue.
function IntentPicker({
  intent,
  onChange,
}: {
  intent: ConnectionPreset;
  onChange: (intent: ConnectionPreset) => void;
}) {
  const { t } = useTranslation();
  const heading = t("mcpOnboarding.connectIntentHeading");
  return (
    <fieldset
      role="radiogroup"
      aria-label={heading}
      data-testid="wizard-intent-picker"
      className="min-w-0"
    >
      <legend className="mb-1.5 text-small font-semibold text-foreground">{heading}</legend>
      <div className="border-t border-border">
        {INTENT_TILES.map((tile) => {
          const selected = tile.intent === intent;
          const titleId = `wizard-intent-${tile.intent}-title`;
          const bodyId = `wizard-intent-${tile.intent}-body`;
          return (
            <label
              key={tile.intent}
              data-testid={`wizard-intent-${tile.intent}`}
              className={cn(
                "flex min-h-[44px] cursor-pointer gap-2.5 border-b border-border px-2.5 py-2.5 transition-colors duration-150 ease-out",
                selected ? "bg-surface-2 shadow-[inset_0_0_0_1px_var(--color-control)]" : "hover:bg-surface-1",
              )}
            >
              <input
                type="radio"
                name="wizard-intent"
                value={tile.intent}
                checked={selected}
                onChange={() => onChange(tile.intent)}
                aria-labelledby={titleId}
                aria-describedby={bodyId}
                className="mt-[3px] size-4 shrink-0 accent-primary"
              />
              <span className="min-w-0">
                <span
                  id={titleId}
                  className={cn("block text-body text-foreground", selected ? "font-bold" : "font-medium")}
                >
                  {t(tile.titleKey)}
                </span>
                <span id={bodyId} className="block text-small text-ink-2">
                  {t(tile.bodyKey)}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

// The generated catalog identifies category membership by parent group title.
function selectedToolsetIds(intent: ConnectionPreset): ReadonlySet<string> {
  const surface = getServerSurface();
  const toolsets = surface.toolsets ?? [];
  const selection = toolsetsForIntent(intent);
  if (selection === "all") return new Set(toolsets.map((toolset) => toolset.id));
  const selectedGroupIds = new Set(
    selection.split(",").flatMap((id) =>
      id === "default" ? surface.default_toolset?.ids ?? [] : [id],
    ),
  );
  const groupIdByTitle = new Map(
    toolsets
      .filter((toolset) => toolset.kind === "group")
      .map((toolset) => [toolset.title, toolset.id] as const),
  );
  return new Set(
    toolsets
      .filter((toolset) => {
        const parentGroupId =
          toolset.kind === "group"
            ? toolset.id
            : groupIdByTitle.get(toolset.group);
        return parentGroupId !== undefined && selectedGroupIds.has(parentGroupId);
      })
      .map((toolset) => toolset.id),
  );
}

// Older payloads can omit toolsets; an undeclared requirement fits no preset.
function fitsHand(entry: SkillCatalogEntry, hand: ReadonlySet<string>) {
  const declared = entry.toolsets ?? [];
  return declared.length > 0 && declared.every((toolsetId) => hand.has(toolsetId));
}

function SkillsThatFit({
  slug,
  intent,
}: {
  slug: string;
  intent: ConnectionPreset;
}) {
  const { t } = useTranslation();
  const catalogQuery = useSkillCatalog(slug);
  const entries = catalogQuery.data?.entries;
  const fitting = useMemo(() => {
    const hand = selectedToolsetIds(intent);
    return (entries ?? []).filter((entry) => fitsHand(entry, hand));
  }, [entries, intent]);
  if (fitting.length === 0) return null;
  return (
    <div className="space-y-2" data-testid="wizard-skills-fit">
      <h4 className="border-b border-border pb-1 text-small font-semibold text-ink-2">
        {t("mcpOnboarding.connectSkillsHeading")}
      </h4>
      <p className="text-small text-muted-foreground">{t("mcpOnboarding.connectSkillsBody")}</p>
      <ul role="list" className="flex flex-wrap gap-x-4 gap-y-1.5">
        {fitting.map((entry) => (
          <li key={entry.catalog_id}>
            <Link
              to={`/${slug}/skills`}
              className={TEXT_LINK}
            >
              {entry.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EnvVar({
  name,
  description,
  required,
}: {
  name: string;
  description: string;
  required?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 border-b border-border py-2">
      <dt className="font-mono text-figure font-semibold text-foreground">{name}</dt>
      <dd className="text-small text-muted-foreground">
        {required ? t("mcpOnboarding.connectRequired") : t("mcpOnboarding.connectOptional")}
      </dd>
      <dd className="w-full text-small text-ink-2">{description}</dd>
    </div>
  );
}

function PackageLink({
  href,
  label,
  testid,
}: {
  href: string;
  label: string;
  testid: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      data-testid={testid}
      className={cn("inline-flex items-center gap-1.5", TEXT_LINK)}
    >
      {label}
      <ExternalLink className="size-3.5" aria-hidden />
    </a>
  );
}
