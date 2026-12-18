// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { Lamp } from "@/components/signal";
import { downloadBlobAs } from "@/lib/download";
import type { RunnerConfig } from "@/features/git/api/use-runner-config";

const PREREQUISITE_MESSAGE_KEYS = {
  agent_key_create: "runnerConfig.prerequisiteMessages.agent_key_create",
  agent_key_export_or_rotate:
    "runnerConfig.prerequisiteMessages.agent_key_export_or_rotate",
  team_binding: "runnerConfig.prerequisiteMessages.team_binding",
  coding_agents_on_path:
    "runnerConfig.prerequisiteMessages.coding_agents_on_path",
  mcp_uv: "runnerConfig.prerequisiteMessages.mcp_uv",
  github_auth: "runnerConfig.prerequisiteMessages.github_auth",
  forge_auth: "runnerConfig.prerequisiteMessages.forge_auth",
  visual_testing: "runnerConfig.prerequisiteMessages.visual_testing",
  git_repo_missing: "runnerConfig.prerequisiteMessages.git_repo_missing",
} as const;

type KnownPrerequisiteCode = keyof typeof PREREQUISITE_MESSAGE_KEYS;
type PrerequisiteMessage = NonNullable<
  RunnerConfig["prerequisite_messages"]
>[number];
type KnownPrerequisiteMessage = Omit<PrerequisiteMessage, "code"> & {
  code: KnownPrerequisiteCode;
};
type RunnerConfigWithKnownPrerequisites = Omit<
  RunnerConfig,
  "prerequisite_messages"
> & {
  prerequisite_messages: KnownPrerequisiteMessage[];
};

const REQUIRED_PREREQUISITE_CODE_GROUPS = [
  ["agent_key_create", "agent_key_export_or_rotate"],
  ["coding_agents_on_path"],
  ["mcp_uv"],
  ["github_auth", "forge_auth"],
] as const satisfies readonly (readonly KnownPrerequisiteCode[])[];

function isKnownPrerequisiteCode(
  code: string,
): code is KnownPrerequisiteCode {
  return Object.prototype.hasOwnProperty.call(PREREQUISITE_MESSAGE_KEYS, code);
}

function isPrerequisiteParams(
  params: unknown,
): params is Record<string, unknown> {
  return typeof params === "object" && params !== null && !Array.isArray(params);
}

function hasExactParamKeys(
  params: Record<string, unknown>,
  expectedKeys: readonly string[],
) {
  const actualKeys = Object.keys(params);
  return (
    actualKeys.length === expectedKeys.length &&
    expectedKeys.every((key) =>
      Object.prototype.hasOwnProperty.call(params, key),
    )
  );
}

function hasExactStringParam(
  params: Record<string, unknown>,
  key: string,
) {
  return hasExactParamKeys(params, [key]) && typeof params[key] === "string";
}

function hasValidPrerequisiteParams(
  code: KnownPrerequisiteCode,
  params: Record<string, unknown>,
) {
  switch (code) {
    case "agent_key_create":
    case "mcp_uv":
    case "github_auth":
    case "visual_testing":
    case "git_repo_missing":
      return hasExactParamKeys(params, []);
    case "agent_key_export_or_rotate":
      return hasExactStringParam(params, "agent_name");
    case "team_binding":
      return hasExactStringParam(params, "workspace_slug");
    case "coding_agents_on_path":
      return (
        hasExactParamKeys(params, ["provider_ids"]) &&
        Array.isArray(params.provider_ids) &&
        params.provider_ids.every(
          (providerId) => typeof providerId === "string",
        )
      );
    case "forge_auth":
      return hasExactStringParam(params, "forge");
  }
}

function isKnownPrerequisiteMessage(
  message: PrerequisiteMessage,
): message is KnownPrerequisiteMessage {
  return (
    isKnownPrerequisiteCode(message.code) &&
    isPrerequisiteParams(message.params) &&
    hasValidPrerequisiteParams(message.code, message.params)
  );
}

function hasExactlyOneCodeFromEachRequiredGroup(
  codes: Set<KnownPrerequisiteCode>,
) {
  return REQUIRED_PREREQUISITE_CODE_GROUPS.every(
    (group) => group.filter((code) => codes.has(code)).length === 1,
  );
}

function hasCompleteStructuredPrerequisites(
  data: RunnerConfig,
): data is RunnerConfigWithKnownPrerequisites {
  const messages = data.prerequisite_messages;
  if (
    messages === undefined ||
    messages.length !== data.prerequisites.length ||
    !messages.every(isKnownPrerequisiteMessage)
  ) {
    return false;
  }

  const codes = messages.map(({ code }) => code);
  const uniqueCodes = new Set(codes);
  return (
    uniqueCodes.size === codes.length &&
    hasExactlyOneCodeFromEachRequiredGroup(uniqueCodes)
  );
}

function normalizePrerequisiteParams(params: Record<string, unknown>) {
  const providerIds = params.provider_ids;
  if (
    !Array.isArray(providerIds) ||
    !providerIds.every((providerId) => typeof providerId === "string")
  ) {
    return params;
  }

  return { ...params, provider_ids: providerIds.join(", ") };
}

interface RunnerConfigFilesProps {
  data: RunnerConfig | undefined;
  isLoading: boolean;
  isError: boolean;
  /** Optional agent-scoped YAML download (GET /agents/{id}/export-config). */
  onDownloadAgentConfig?: () => void | Promise<void>;
  onRetry?: () => void;
}

// The download-the-config surface, extracted from git/RunnerConfigDialog so the
// board git page AND the launch wizard share one implementation. Renders the
// board-scoped runner.yaml + mcp-config.json (from runner-config) and, when
// provided, the agent-scoped config bundle.
export function RunnerConfigFiles({
  data,
  isLoading,
  isError,
  onDownloadAgentConfig,
  onRetry,
}: RunnerConfigFilesProps) {
  const { t } = useTranslation();
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const download = async () => {
    if (!onDownloadAgentConfig || downloading) return;
    setDownloading(true);
    setDownloadError(false);
    try {
      await onDownloadAgentConfig();
    } catch {
      setDownloadError(true);
    } finally {
      setDownloading(false);
    }
  };

  if (isLoading) {
    return (
      <SkeletonRegion className="grid gap-[10px]">
        <Skeleton className="h-[18px] w-2/3" />
        <Skeleton className="h-[64px] w-full" />
        <Skeleton className="h-[36px] w-full" />
      </SkeletonRegion>
    );
  }
  if (isError || !data) {
    return (
      <div role="alert" className="grid justify-items-start gap-[8px]">
        <p className="flex items-start gap-[8px] text-body text-failure">
          <Lamp kind="failure" className="mt-[5px]" />
          {t("runnerConfig.error")}
        </p>
        {onRetry && <Button variant="outline" onClick={onRetry}>{t("runners.retry")}</Button>}
      </div>
    );
  }

  const prerequisites = hasCompleteStructuredPrerequisites(data)
    ? data.prerequisite_messages.map(({ code, params }) =>
        t(
          PREREQUISITE_MESSAGE_KEYS[code],
          { replace: normalizePrerequisiteParams(params) },
        ),
      )
    : data.prerequisites;

  return (
    <div className="grid gap-[18px]">
      {downloadError && (
        <p role="alert" className="flex items-start gap-[8px] text-body text-failure">
          <Lamp kind="failure" className="mt-[5px]" />
          {t("runner.launchWizard.downloadError")}
        </p>
      )}
      <section className="grid gap-[8px]">
        <h3 className="text-body font-semibold text-foreground">
          {t("runnerConfig.prerequisitesHeading")}
        </h3>
        <ol className="grid list-decimal gap-y-[6px] pl-[1.4em] text-body text-ink-2 marker:font-data marker:text-figure marker:text-muted-foreground">
          {prerequisites.map((item, index) => (
            <li key={index} className="pl-[4px]">
              {item}
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-[8px]">
        <h3 className="text-body font-semibold text-foreground">
          {t("runnerConfig.filesHeading")}
        </h3>
        <p className="text-small text-ink-2">{t("runnerConfig.filesHint")}</p>
        <div className="flex flex-wrap gap-[8px]">
          {onDownloadAgentConfig ? (
            <Button variant="outline" onClick={() => void download()} disabled={downloading} data-testid="download-agent-config">
              <Download aria-hidden="true" />
              {t("runnerConfig.configBundle")}
            </Button>
          ) : (
            <Button
              variant="outline"
              onClick={() => downloadBlobAs("runner.yaml", new Blob([data.runner_yaml], { type: "text/yaml" }))}
              data-testid="download-board-yaml"
            >
              <Download aria-hidden="true" />
              <span className="font-data font-normal">runner.yaml</span>
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() =>
              downloadBlobAs(
                "mcp-config.json",
                new Blob([data.mcp_config_json], { type: "application/json" }),
              )
            }
            data-testid="download-mcp-config"
          >
            <Download aria-hidden="true" />
            <span className="font-data font-normal">mcp-config.json</span>
          </Button>
        </div>
      </section>
    </div>
  );
}
