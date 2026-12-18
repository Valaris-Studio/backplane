// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Lamp } from "@/components/signal";
import { runnerConfigShellPath } from "../../utils/runnerConfigPath";
import { useBoards } from "@/features/kanban/api/use-boards";
import { useRunnerConfig } from "@/features/git/api/use-runner-config";
import { downloadAgentConfigBundle } from "../../utils/exportConfig";
import { RunnerConfigFiles } from "./RunnerConfigFiles";
import { GetRunnerBlock } from "./GetRunnerBlock";
import { CommandBlock } from "./CommandBlock";
import { BOARD_PICKER } from "./board-picker";

interface RunnerLaunchPanelProps {
  slug: string;
  agentId: string;
  agentName: string;
}

// Everything an operator needs to (re)launch an EXISTING runner: pick the board
// to target, grab its config bundle, and copy the launch command. Unlike the
// creation wizard, the raw api key is never re-shown here — it was revealed once
// at creation, so the command uses the $VALARIS_API_KEY placeholder and we point
// the operator at key rotation if they lost it.
export function RunnerLaunchPanel({ slug, agentId, agentName }: RunnerLaunchPanelProps) {
  const { t } = useTranslation();
  const boardPickerId = useId();
  const { data: boards, isPending: boardsPending, isError: boardsError, refetch: retryBoards } = useBoards(slug);
  const [boardId, setBoardId] = useState<string>("");
  const effectiveBoard = boardId || boards?.[0]?.id || "";
  // Scope the prerequisites to THIS runner — it already exists and was bound,
  // so the create/bind checklist items would just confuse the operator.
  const { data, isLoading, isError, refetch } = useRunnerConfig(
    slug,
    effectiveBoard,
    !!effectiveBoard,
    agentId,
  );

  const command = `VALARIS_API_KEY=$VALARIS_API_KEY ./backplane-runner -config ${runnerConfigShellPath(agentName)}`;
  // The bare binary drops into the TUI setup wizard, which prompts for its own
  // credentials — it only auto-discovers `runner.yaml`, never the export
  // bundle's `runner-<name>.yaml`, so the two paths must not be conflated.
  const interactiveCommand = "./backplane-runner";

  return (
    <div className="grid gap-[16px]">
      {boards && boards.length > 1 ? (
        <div className="grid gap-[6px]">
          <label htmlFor={boardPickerId} className="text-small font-semibold text-foreground">
            {t("runner.launchPanel.boardPicker")}
          </label>
          <select
            id={boardPickerId}
            className={BOARD_PICKER}
            value={effectiveBoard}
            onChange={(e) => setBoardId(e.target.value)}
            data-testid="launch-board-picker"
          >
            {boards.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <GetRunnerBlock />

      {boardsPending ? (
        <p role="status" className="text-body text-ink-2" data-testid="launch-boards-pending">{t("common.loading")}</p>
      ) : boardsError ? (
        <div role="alert" className="grid justify-items-start gap-[8px]" data-testid="launch-boards-error">
          <p className="flex items-start gap-[8px] text-body text-failure">
            <Lamp kind="failure" className="mt-[5px]" />
            {t("runner.launchWizard.boardsError")}
          </p>
          <Button variant="outline" onClick={() => void retryBoards()}>{t("runners.retry")}</Button>
        </div>
      ) : !boards?.length ? (
        <p className="text-body text-ink-2" data-testid="launch-boards-empty">
          {t("runner.launchWizard.boardsEmpty")}
        </p>
      ) : (
        <RunnerConfigFiles
          data={data}
          isLoading={isLoading}
          isError={isError}
          onRetry={() => void refetch()}
          onDownloadAgentConfig={() => downloadAgentConfigBundle(agentId, agentName)}
        />
      )}

      <CommandBlock
        testid="launch-interactive-block"
        title={t("runner.launchWizard.launchInteractive")}
        command={interactiveCommand}
        commandTestId="launch-command-interactive"
        hint={t("runner.launchWizard.launchInteractiveHint")}
      />

      <CommandBlock
        title={t("runner.launchWizard.launchCommand")}
        command={command}
        commandTestId="launch-command"
        hint={t("runner.launchWizard.launchCommandHint")}
      />

      <p className="border-t border-border pt-[12px] text-small text-ink-2">
        {t("runner.launchPanel.apiKeyNote")}
      </p>
    </div>
  );
}
