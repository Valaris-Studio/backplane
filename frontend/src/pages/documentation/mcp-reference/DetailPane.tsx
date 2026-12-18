// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RefObject } from "react";
import { ArrowLeft } from "lucide-react";
import { DangerZone } from "../callouts";
import { useDocumentationSectionTranslator } from "../section-localization";
import { useDocumentationCopy } from "../use-documentation-copy";
import { CopyButton } from "./CopyButton";
import { ParamsGrid } from "./ParamsGrid";
import { TerminalPromptBlock } from "./TerminalPromptBlock";
import { ToolAnnotationBadges } from "./ToolAnnotationBadges";
import { ToolKindBadge } from "./ToolKindBadge";
import { PROMPT_ROLE_LABELS } from "./roleLabels";
import { getServerSurface, getServerSurfaceTool } from "./data";
import type { PromptDoc, ResourceDoc, ToolDoc } from "./data";

export type ResolvedSelection =
  | { kind: "tool"; tool: ToolDoc }
  | { kind: "prompt"; prompt: PromptDoc }
  | { kind: "resource"; resource: ResourceDoc };

interface DetailPaneProps {
  resolved: ResolvedSelection;
  onSelectTool: (name: string) => void;
  onBack?: () => void;
  // Programmatic focus target for the mobile pane swap (tabIndex -1 container).
  focusRef?: RefObject<HTMLDivElement | null>;
}

function DetailHeading({ children }: { children: string }) {
  return (
    <h3 className="border-b border-border pb-1 font-sans text-fine font-semibold text-ink-2">
      {children}
    </h3>
  );
}

function FullIdRow({ fullId }: { fullId: string }) {
  const { copy } = useDocumentationCopy();
  return (
    <div className="flex items-center gap-2 rounded-sm bg-surface-1 py-1 pr-1 pl-3">
      <code className="min-w-0 flex-1 truncate font-mono text-figure text-foreground">
        {fullId}
      </code>
      <CopyButton text={fullId} label={copy.mcpReference.copyToolId} />
    </div>
  );
}

function ToolDetail({
  tool,
  onSelectTool,
}: {
  tool: ToolDoc;
  onSelectTool: (name: string) => void;
}) {
  const { copy } = useDocumentationCopy();
  const translate = useDocumentationSectionTranslator();
  const wireTool = getServerSurfaceTool(tool.name);
  const inDefaultHand =
    getServerSurface().default_toolset?.tools.includes(tool.name) ?? false;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2
          data-doc-technical
          className="font-mono text-section font-semibold break-all text-foreground"
        >
          {tool.name}
        </h2>
        <ToolKindBadge kind={tool.kind} />
        {wireTool ? (
          <ToolAnnotationBadges annotations={wireTool.annotations} />
        ) : null}
        {inDefaultHand ? (
          // A word in ink like the other hints: theme tokens, no palette colour.
          <span
            data-testid="tool-in-default-hand"
            className="font-sans text-small font-semibold text-foreground"
          >
            {copy.mcpReference.inDefaultHand}
          </span>
        ) : null}
      </div>
      <FullIdRow fullId={`mcp__valaris__${tool.name}`} />
      <p className="max-w-[68ch] text-body text-foreground">
        {translate(tool.description)}
      </p>

      {wireTool ? (
        <section className="space-y-2">
          <DetailHeading>{copy.mcpReference.wireDescriptionTitle}</DetailHeading>
          {/* Literal wire text the model receives: never translated. */}
          <pre
            data-doc-technical
            className="rounded-sm bg-[color-mix(in_oklab,var(--color-foreground)_6%,transparent)] px-3 py-2 font-mono text-figure leading-6 break-words whitespace-pre-wrap text-ink-2"
          >
            {wireTool.description}
          </pre>
        </section>
      ) : null}

      <section className="space-y-2">
        <DetailHeading>{copy.mcpReference.parameters}</DetailHeading>
        <ParamsGrid params={tool.params} />
      </section>

      {tool.gotchas && tool.gotchas.length > 0 ? (
        <section className="space-y-2">
          <DetailHeading>{copy.mcpReference.gotchas}</DetailHeading>
          <ul className="max-w-[68ch] list-disc space-y-1 pl-5 text-body text-foreground marker:text-muted-foreground">
            {tool.gotchas.map((gotcha) => (
              <li key={gotcha}>{translate(gotcha)}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {tool.danger ? (
        <DangerZone title={copy.mcpReference.dangerZone}>
          {translate(tool.danger)}
        </DangerZone>
      ) : null}

      <section className="space-y-2">
        <DetailHeading>{copy.mcpReference.examplePrompt}</DetailHeading>
        <TerminalPromptBlock prompt={tool.examplePrompt} />
      </section>

      {tool.related && tool.related.length > 0 ? (
        <section className="space-y-2">
          <DetailHeading>{copy.mcpReference.relatedTools}</DetailHeading>
          <div className="flex flex-wrap gap-1.5">
            {tool.related.map((name) => (
              <button
                key={name}
                type="button"
                data-doc-technical
                onClick={() => onSelectTool(name)}
                className="min-h-[30px] rounded-sm px-2 py-1 font-mono text-figure text-foreground shadow-[inset_0_0_0_1px_var(--color-border)] transition-colors duration-150 ease-out hover:bg-surface-1 hover:shadow-[inset_0_0_0_1px_var(--color-control)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {name}
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function PromptDetail({ prompt }: { prompt: PromptDoc }) {
  const { copy } = useDocumentationCopy();
  const translate = useDocumentationSectionTranslator();
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2
          data-doc-technical
          className="font-mono text-section font-semibold break-all text-foreground"
        >
          {prompt.name}
        </h2>
        <span className="font-sans text-small font-semibold text-ink-2">
          {translate(PROMPT_ROLE_LABELS[prompt.role])}
        </span>
      </div>
      <p className="max-w-[68ch] text-body text-foreground">
        {translate(prompt.description)}
      </p>
      <section className="space-y-2">
        <DetailHeading>{copy.mcpReference.parameters}</DetailHeading>
        <ParamsGrid params={prompt.params} />
      </section>
      <section className="space-y-2">
        <DetailHeading>{copy.mcpReference.examplePrompt}</DetailHeading>
        <TerminalPromptBlock prompt={prompt.examplePrompt} />
      </section>
    </div>
  );
}

function ResourceDetail({ resource }: { resource: ResourceDoc }) {
  const translate = useDocumentationSectionTranslator();
  return (
    <div className="space-y-5">
      <h2
        data-doc-technical
        className="font-mono text-section font-semibold break-all text-foreground"
      >
        {resource.uri}
      </h2>
      <p className="max-w-[68ch] text-body text-foreground">
        {translate(resource.description)}
      </p>
    </div>
  );
}

export function DetailPane({
  resolved,
  onSelectTool,
  onBack,
  focusRef,
}: DetailPaneProps) {
  const { copy } = useDocumentationCopy();
  return (
    <div
      data-testid="mcp-detail"
      ref={focusRef}
      tabIndex={-1}
      className="min-w-0 space-y-4 outline-none"
    >
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm text-body font-medium text-foreground underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          {copy.mcpReference.backToList}
        </button>
      ) : null}
      {resolved.kind === "tool" ? (
        <ToolDetail tool={resolved.tool} onSelectTool={onSelectTool} />
      ) : resolved.kind === "prompt" ? (
        <PromptDetail prompt={resolved.prompt} />
      ) : (
        <ResourceDetail resource={resolved.resource} />
      )}
    </div>
  );
}
