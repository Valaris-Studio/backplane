// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  CLAUDE_CODE_MCP_COMMAND,
  CODEX_LOGIN_COMMAND,
  REMOTE_AGENTS,
  claudeCodeAddCommand,
  codexAddCommand,
  type RemoteAgent,
} from "../remote-agents";
import { CopyableBlock } from "./CopyableBlock";

export function StepRemoteConnect({
  remoteMcpUrl,
  agent,
  onAgentChange,
  onNext,
}: {
  remoteMcpUrl: string;
  agent: RemoteAgent;
  onAgentChange: (agent: RemoteAgent) => void;
  onNext: () => void;
}) {
  const { t } = useTranslation();
  const nextHeadingId = useId();

  return (
    <div className="space-y-5" data-testid="wizard-step-remote-connect">
      <p className="text-body text-ink-2">{t("mcpOnboarding.remote.connectIntro")}</p>

      <CopyableBlock
        label={t("mcpOnboarding.remote.urlLabel")}
        value={remoteMcpUrl}
        copyLabel={t("a11y.mcpOnboarding.remote.copyUrl")}
        testid="wizard-remote-url"
      />

      <AgentPicker agent={agent} onChange={onAgentChange} />

      <div data-testid="wizard-remote-agent-steps" className="space-y-3">
        <AgentSteps agent={agent} remoteMcpUrl={remoteMcpUrl} />
      </div>

      <section
        aria-labelledby={nextHeadingId}
        data-testid="wizard-remote-next"
        className="border-t border-border pt-3"
      >
        <h3 id={nextHeadingId} className="font-display text-lead leading-[21px] font-semibold text-foreground">
          {t("mcpOnboarding.remote.nextHeading")}
        </h3>
        <p className="mt-1 text-body text-ink-2">{t("mcpOnboarding.remote.nextBody")}</p>
      </section>

      <DialogFooter>
        <Button onClick={onNext} data-testid="wizard-next">
          {t("mcpOnboarding.next")}
        </Button>
      </DialogFooter>
    </div>
  );
}

// Native radios, as in StepConnect's IntentPicker: keyboard-navigable with no
// custom roving tabindex.
function AgentPicker({ agent, onChange }: { agent: RemoteAgent; onChange: (agent: RemoteAgent) => void }) {
  const { t } = useTranslation();
  const heading = t("mcpOnboarding.remote.agentHeading");
  return (
    <fieldset role="radiogroup" aria-label={heading} className="min-w-0">
      <legend className="mb-1.5 text-small font-semibold text-foreground">{heading}</legend>
      {/* The choice shows by fill, control boundary and weight, not by hue. */}
      <div className="flex flex-wrap gap-1.5">
        {REMOTE_AGENTS.map((candidate) => (
          <label
            key={candidate}
            className={cn(
              "flex min-h-[36px] cursor-pointer items-center gap-2 rounded-sm px-2.5 text-body text-foreground transition-colors duration-150 ease-out",
              candidate === agent
                ? "bg-surface-2 font-bold shadow-[inset_0_0_0_1px_var(--color-control)]"
                : "font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--color-border)] hover:bg-surface-1",
            )}
          >
            <input
              type="radio"
              name="wizard-remote-agent"
              value={candidate}
              checked={candidate === agent}
              onChange={() => onChange(candidate)}
              className="h-4 w-4 shrink-0 accent-primary"
            />
            {t(`mcpOnboarding.remote.agents.${candidate}.label`)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function AgentSteps({ agent, remoteMcpUrl }: { agent: RemoteAgent; remoteMcpUrl: string }) {
  const { t } = useTranslation();
  const copy = (key: string) => t(`mcpOnboarding.remote.agents.${agent}.${key}`);
  const terminal = t("mcpOnboarding.remote.terminalLabel");

  switch (agent) {
    case "codex-cli":
      return (
        <Steps>
          <Step text={copy("add")}>
            <CopyableBlock
              label={terminal}
              value={codexAddCommand(remoteMcpUrl)}
              copyLabel={t("a11y.mcpOnboarding.remote.copyCodexAdd")}
            />
          </Step>
          <Step text={copy("signIn")}>
            <CopyableBlock
              label={terminal}
              value={CODEX_LOGIN_COMMAND}
              copyLabel={t("a11y.mcpOnboarding.remote.copyCodexLogin")}
            />
          </Step>
        </Steps>
      );
    case "codex-app":
      return (
        <Steps>
          <Step text={copy("openSettings")} />
          <Step text={copy("addServer")} />
          <Step text={copy("signIn")} />
        </Steps>
      );
    case "claude-code":
      return (
        <Steps>
          <Step text={copy("add")}>
            <CopyableBlock
              label={terminal}
              value={claudeCodeAddCommand(remoteMcpUrl)}
              copyLabel={t("a11y.mcpOnboarding.remote.copyClaudeCodeAdd")}
            />
          </Step>
          <Step text={copy("signIn")}>
            <CopyableBlock
              label={t("mcpOnboarding.remote.claudeCodeLabel")}
              value={CLAUDE_CODE_MCP_COMMAND}
              copyLabel={t("a11y.mcpOnboarding.remote.copyClaudeCodeMcp")}
            />
          </Step>
        </Steps>
      );
    case "claude-apps":
      return (
        <>
          <Steps>
            <Step text={copy("openConnectors")} />
            <Step text={copy("addCustom")} />
            <Step text={copy("pasteUrl")} />
            <Step text={copy("oauth")} />
            <Step text={copy("connect")} />
          </Steps>
          <ClaudeNotes />
        </>
      );
    case "claude-mobile":
      return (
        <>
          <Steps>
            <Step text={copy("addOnce")} />
            <Step text={copy("available")} />
          </Steps>
          <ClaudeNotes />
        </>
      );
  }
}

function Steps({ children }: { children: React.ReactNode }) {
  return (
    <ol className="list-decimal space-y-3.5 pl-5 text-body marker:font-data marker:text-figure marker:text-muted-foreground">
      {children}
    </ol>
  );
}

function Step({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <li className="space-y-2 pl-1">
      <p>{text}</p>
      {children}
    </li>
  );
}

function ClaudeNotes() {
  const { t } = useTranslation();
  return (
    <ul className="list-disc space-y-1.5 pl-5 text-small text-ink-2 marker:text-muted-foreground">
      <li>{t("mcpOnboarding.remote.claudeTeam")}</li>
      <li>{t("mcpOnboarding.remote.claudeReach")}</li>
    </ul>
  );
}
