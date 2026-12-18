// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { cn } from "@/lib/utils";
import { HelpIcon } from "./HelpIcon";
import {
  CLAUDE_BUILTINS,
  VALARIS_MCP_TOOLS,
  categorizeTool,
  lookupTool,
  type ToolCategory,
  type ToolEntry,
} from "../../lib/toolCatalog";

interface Props {
  value: string[];
  onChange: (tools: string[]) => void;
  id?: string;
}

type GroupKey = ToolCategory;

const GROUP_ORDER: GroupKey[] = ["claude_builtin", "valaris_mcp", "other"];

const GROUP_I18N: Record<GroupKey, { title: string; tooltip: string }> = {
  claude_builtin: {
    title: "pipelineBuilder.llm.toolPicker.groups.claudeBuiltins.title",
    tooltip: "pipelineBuilder.llm.toolPicker.groups.claudeBuiltins",
  },
  valaris_mcp: {
    title: "pipelineBuilder.llm.toolPicker.groups.valarisMcp.title",
    tooltip: "pipelineBuilder.llm.toolPicker.groups.valarisMcp",
  },
  other: {
    title: "pipelineBuilder.llm.toolPicker.groups.other.title",
    tooltip: "pipelineBuilder.llm.toolPicker.groups.other",
  },
};

export function ToolPicker({ value, onChange, id }: Props) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [customInput, setCustomInput] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<GroupKey, boolean>>({
    claude_builtin: true,
    valaris_mcp: false,
    other: true,
  });

  const selectedSet = useMemo(() => new Set(value), [value]);

  const filteredBuiltins = filterTools(CLAUDE_BUILTINS, query, t);
  const filteredValaris = filterTools(VALARIS_MCP_TOOLS, query, t);

  const customSelected = useMemo(
    () => value.filter((id) => !lookupTool(id)),
    [value],
  );

  function toggle(id: string) {
    if (selectedSet.has(id)) onChange(value.filter((v) => v !== id));
    else onChange([...value, id]);
  }

  function addCustom() {
    const raw = customInput.trim();
    if (!raw || selectedSet.has(raw)) {
      setCustomInput("");
      return;
    }
    onChange([...value, raw]);
    setCustomInput("");
  }

  function handleCustomKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      addCustom();
    }
  }

  function toggleGroup(key: GroupKey) {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <div id={id} className="space-y-[10px]">
      {value.length > 0 ? (
        <ul role="list" className="flex flex-wrap gap-[6px]">
          {value.map((toolId) => {
            const category = categorizeTool(toolId);
            const known = lookupTool(toolId);
            const label = known?.label ?? toolId;
            // Unknown / custom tool ids don't have a summary in the catalog;
            // fall back to the generic toolBadge tooltip key so keyboard users
            // always get context, not just a bare id.
            const summaryOverride = known ? t(known.summaryKey) : undefined;
            return (
              <li key={toolId}>
                <Badge
                  variant={category === "other" ? "outline" : "secondary"}
                  className={cn(
                    "gap-[2px] border-control py-0 pr-0 text-foreground",
                    category !== "other" && "pl-[6px]",
                  )}
                >
                  <RichTooltip
                    i18nKey="pipelineBuilder.llm.toolPicker.groups.toolBadge"
                    summary={summaryOverride}
                    side="top"
                  >
                    <span className="font-mono text-fine">{label}</span>
                  </RichTooltip>
                  <button
                    type="button"
                    onClick={() => toggle(toolId)}
                    aria-label={t("pipelineBuilder.llm.toolPicker.remove", { tool: label })}
                    className="inline-flex size-[24px] items-center justify-center rounded-[var(--radius-cap)] text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-[44px]"
                  >
                    <X className="size-[13px]" aria-hidden />
                  </button>
                </Badge>
              </li>
            );
          })}
        </ul>
      ) : null}

      <Input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("pipelineBuilder.llm.toolPicker.searchPlaceholder")}
        aria-label={t("pipelineBuilder.llm.toolPicker.searchPlaceholder")}
      />

      {GROUP_ORDER.map((key) => {
        const { title: titleKey, tooltip: tooltipKey } = GROUP_I18N[key];
        const groupTools =
          key === "claude_builtin"
            ? filteredBuiltins
            : key === "valaris_mcp"
              ? filteredValaris
              : [];
        // When a query is active, auto-expand any group that has matches so
        // the user doesn't have to manually open every collapsed section to
        // discover where their hits are. Empty groups stay collapsed.
        const hasMatches = key === "other" ? customSelected.length > 0 : groupTools.length > 0;
        const isOpen = (query.trim() !== "" && hasMatches) || openGroups[key];
        const selectedInGroup =
          key === "other"
            ? customSelected.length
            : groupTools.filter((tool) => selectedSet.has(tool.id)).length;
        const totalInGroup = key === "other" ? customSelected.length : groupTools.length;

        return (
          <div key={key} className="border-b border-border first-of-type:border-t">
            <div className="flex items-center gap-[4px]">
              <button
                type="button"
                onClick={() => toggleGroup(key)}
                className="flex min-h-[40px] min-w-0 flex-1 items-center justify-between gap-[8px] rounded-[var(--radius-cap)] px-[4px] text-left text-body font-semibold text-foreground transition-colors duration-150 ease-out hover:bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px]"
                aria-expanded={isOpen}
              >
                <span className="flex min-w-0 items-center gap-[8px]">
                  {isOpen ? (
                    <ChevronDown className="size-[16px] shrink-0 text-ink-2" aria-hidden />
                  ) : (
                    <ChevronRight className="size-[16px] shrink-0 text-ink-2" aria-hidden />
                  )}
                  {t(titleKey)}
                </span>
                <span className="shrink-0 font-data text-figure font-normal text-ink-2">
                  {selectedInGroup}/{totalInGroup}
                </span>
              </button>
              <RichTooltip i18nKey={tooltipKey}>
                <HelpIcon topic={t(titleKey)} className="m-[6px] size-[14px]" />
              </RichTooltip>
            </div>
            {isOpen ? (
              <div className="pb-[8px] pl-[24px]">
                {key === "other" ? (
                  <OtherGroup
                    selected={customSelected}
                    input={customInput}
                    onInputChange={setCustomInput}
                    onAdd={addCustom}
                    onRemove={toggle}
                    onInputKeyDown={handleCustomKey}
                  />
                ) : groupTools.length === 0 ? (
                  <p className="py-[8px] text-small text-muted-foreground">
                    {t("pipelineBuilder.llm.toolPicker.noMatches")}
                  </p>
                ) : (
                  <ul className="flex flex-col">
                    {groupTools.map((tool) => (
                      <ToolRow
                        key={tool.id}
                        tool={tool}
                        summary={t(tool.summaryKey)}
                        checked={selectedSet.has(tool.id)}
                        onToggle={() => toggle(tool.id)}
                      />
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function ToolRow({
  tool,
  summary,
  checked,
  onToggle,
}: {
  tool: ToolEntry;
  summary: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <li>
      <label
        className={cn(
          "flex min-h-[40px] cursor-pointer items-start gap-[10px] rounded-[var(--radius-cap)] px-[4px] py-[6px] transition-colors duration-150 ease-out hover:bg-surface-1",
          checked && "bg-surface-1",
        )}
      >
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          className="mt-[3px] size-[16px] shrink-0 accent-primary"
        />
        <span className="flex min-w-0 flex-col gap-[2px]">
          <span className={cn("font-mono text-small text-foreground", checked && "font-bold")}>
            {tool.label}
          </span>
          <span className="text-small text-ink-2">{summary}</span>
        </span>
      </label>
    </li>
  );
}

function OtherGroup({
  selected,
  input,
  onInputChange,
  onAdd,
  onRemove,
  onInputKeyDown,
}: {
  selected: string[];
  input: string;
  onInputChange: (v: string) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onInputKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-[8px]">
      {selected.length > 0 ? (
        <ul role="list">
          {selected.map((id) => (
            <li
              key={id}
              className="flex min-h-[36px] items-center justify-between gap-[8px] border-b border-border"
            >
              <span className="min-w-0 font-mono text-small [overflow-wrap:anywhere]">{id}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => onRemove(id)}
                className="text-muted-foreground hover:text-failure"
                aria-label={t("pipelineBuilder.llm.toolPicker.remove", { tool: id })}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-small text-muted-foreground">
          {t("pipelineBuilder.llm.toolPicker.groups.other.empty")}
        </p>
      )}
      <div className="flex gap-[8px]">
        <Input
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={onInputKeyDown}
          placeholder={t("pipelineBuilder.llm.toolPicker.groups.other.placeholder")}
          aria-label={t("pipelineBuilder.llm.toolPicker.groups.other.placeholder")}
          className="font-mono"
        />
        <Button
          type="button"
          variant="outline"
          onClick={onAdd}
          disabled={!input.trim()}
          aria-label={t("pipelineBuilder.llm.toolPicker.groups.other.add")}
        >
          <Plus />
          {t("common.add")}
        </Button>
      </div>
    </div>
  );
}

function filterTools(
  tools: ToolEntry[],
  query: string,
  translate: (key: string) => string,
): ToolEntry[] {
  if (!query.trim()) return tools;
  const q = query.trim().toLowerCase();
  return tools.filter(
    (tool) =>
      tool.label.toLowerCase().includes(q) ||
      tool.id.toLowerCase().includes(q) ||
      translate(tool.summaryKey).toLowerCase().includes(q),
  );
}
