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
    <div className="space-y-4" data-testid="wizard-step-remote-connect">
      <p className="text-sm leading-relaxed text-muted-foreground">{t("mcpOnboarding.remote.connectIntro")}</p>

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
        className="space-y-1 rounded-[var(--radius-md)] border border-border/60 bg-[color:var(--color-surface-2)] px-3.5 py-3"
      >
        <h3 id={nextHeadingId} className="text-sm font-medium text-foreground">
          {t("mcpOnboarding.remote.nextHeading")}
        </h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{t("mcpOnboarding.remote.nextBody")}</p>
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
    <fieldset role="radiogroup" aria-label={heading} className="space-y-2">
      <legend className="mb-2 text-sm font-medium text-foreground">{heading}</legend>
      <div className="flex flex-wrap gap-2">
        {REMOTE_AGENTS.map((candidate) => (
          <label
            key={candidate}
            className={cn(
              "flex cursor-pointer items-center gap-2 rounded-[var(--radius-md)] border px-3 py-2 text-sm transition-colors",
              candidate === agent ? "border-primary bg-primary/5" : "border-border/60 hover:border-border",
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
  return <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed marker:text-muted-foreground">{children}</ol>;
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
    <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted-foreground">
      <li>{t("mcpOnboarding.remote.claudeTeam")}</li>
      <li>{t("mcpOnboarding.remote.claudeReach")}</li>
    </ul>
  );
}
