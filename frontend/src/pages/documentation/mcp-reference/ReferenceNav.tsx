// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RefObject } from "react";
import { cn } from "@/lib/utils";
import { useDocumentationSectionTranslator } from "../section-localization";
import { useDocumentationCopy } from "../use-documentation-copy";
import { CATEGORIES, GROUPS } from "./data";
import type { PromptDoc, ResourceDoc, ToolDoc, ToolKind } from "./data";
import type { ReferenceSelection } from "./selection";

export type KindFilter = ToolKind | "all";

const KIND_FILTERS: KindFilter[] = ["all", "read", "write", "composite"];

interface ReferenceNavProps {
  tools: ToolDoc[];
  prompts: PromptDoc[];
  resources: ResourceDoc[];
  selection: ReferenceSelection;
  onSelect: (selection: NonNullable<ReferenceSelection>) => void;
  search: string;
  onSearchChange: (value: string) => void;
  kindFilter: KindFilter;
  onKindFilterChange: (value: KindFilter) => void;
  searchRef: RefObject<HTMLInputElement | null>;
}

function GroupHeading({ label }: { label: string }) {
  return <p className="border-b border-border pb-1 text-fine font-semibold text-muted-foreground">{label}</p>;
}

function NavItemButton({
  label,
  selected,
  onClick,
  selectionId,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
  // '<kind>-<id>' handle so the mobile back transition can restore focus here.
  selectionId: string;
}) {
  return (
    <button
      type="button"
      data-doc-technical
      onClick={onClick}
      data-selection={selectionId}
      aria-current={selected ? "true" : undefined}
      // The selection shows by fill, control boundary and weight, not by hue.
      className={cn(
        "flex min-h-[44px] w-full items-center truncate rounded-sm px-2 text-left font-mono text-figure transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-[28px]",
        selected
          ? "bg-surface-2 font-bold text-foreground shadow-[inset_0_0_0_1px_var(--color-control)]"
          : "text-ink-2 hover:bg-surface-1 hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}

export function ReferenceNav({
  tools,
  prompts,
  resources,
  selection,
  onSelect,
  search,
  onSearchChange,
  kindFilter,
  onKindFilterChange,
  searchRef,
}: ReferenceNavProps) {
  const { copy } = useDocumentationCopy();
  const translate = useDocumentationSectionTranslator();
  const isSelected = (kind: NonNullable<ReferenceSelection>["kind"], id: string) =>
    selection?.kind === kind && selection.id === id;

  return (
    <nav aria-label={copy.mcpReference.navAriaLabel} className="space-y-5">
      <input
        ref={searchRef}
        type="search"
        aria-label={copy.mcpReference.searchAriaLabel}
        placeholder={copy.mcpReference.searchPlaceholder}
        value={search}
        onChange={(event) => onSearchChange(event.target.value)}
        className="h-[40px] w-full rounded-sm border border-control bg-background px-3 text-body text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />

      <div
        className="flex flex-wrap gap-1"
        role="group"
        aria-label={copy.mcpReference.filterAriaLabel}
      >
        {KIND_FILTERS.map((filter) => (
          <button
            key={filter}
            type="button"
            aria-pressed={kindFilter === filter}
            onClick={() => onKindFilterChange(filter)}
            className={cn(
              "min-h-[44px] rounded-sm px-2.5 text-small transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-[30px]",
              kindFilter === filter
                ? "bg-surface-2 font-bold text-foreground shadow-[inset_0_0_0_1px_var(--color-control)]"
                : "font-medium text-ink-2 hover:bg-surface-1 hover:text-foreground",
            )}
          >
            {copy.mcpReference.filterLabels[filter]}
          </button>
        ))}
      </div>

      {tools.length === 0 && prompts.length === 0 && resources.length === 0 ? (
        <div className="space-y-2 border-y border-border py-3 text-body text-ink-2">
          <p>
            {search.trim()
              ? copy.mcpReference.noMatchesFor.replace(
                  "{{query}}",
                  search.trim(),
                )
              : copy.mcpReference.noMatches}
          </p>
          <button
            type="button"
            onClick={() => {
              onSearchChange("");
              onKindFilterChange("all");
            }}
            className="rounded-sm text-body font-medium text-foreground underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {copy.mcpReference.clearSearchAndFilters}
          </button>
        </div>
      ) : null}

      {GROUPS.map((group) => {
        const groupCategories = CATEGORIES.map((category) => ({
          ...category,
          tools: tools.filter((tool) => tool.category === category.id),
        })).filter(
          (category) => category.group === group && category.tools.length > 0,
        );
        if (groupCategories.length === 0) return null;
        return (
          <div key={group} className="space-y-3">
            <GroupHeading label={translate(group)} />
            {groupCategories.map((category) => (
              <div
                key={category.id}
                data-testid={`mcp-cat-${category.id}`}
                className="space-y-1"
              >
                <div className="flex items-baseline justify-between gap-2 px-2">
                  <span className="text-small font-semibold text-foreground">
                    {translate(category.title)}
                  </span>
                  <span className="font-data text-figure text-muted-foreground">
                    {category.tools.length}
                  </span>
                </div>
                <ul className="space-y-0.5">
                  {category.tools.map((tool) => (
                    <li key={tool.name}>
                      <NavItemButton
                        label={tool.name}
                        selected={isSelected("tool", tool.name)}
                        onClick={() => onSelect({ kind: "tool", id: tool.name })}
                        selectionId={`tool-${tool.name}`}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        );
      })}

      {prompts.length > 0 ? (
        <div className="space-y-1.5">
          <GroupHeading label={copy.mcpReference.promptsGroup} />
          <ul className="space-y-0.5">
            {prompts.map((prompt) => (
              <li key={prompt.name}>
                <NavItemButton
                  label={prompt.name}
                  selected={isSelected("prompt", prompt.name)}
                  onClick={() => onSelect({ kind: "prompt", id: prompt.name })}
                  selectionId={`prompt-${prompt.name}`}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {resources.length > 0 ? (
        <div className="space-y-1.5">
          <GroupHeading label={copy.mcpReference.resourcesGroup} />
          <ul className="space-y-0.5">
            {resources.map((resource) => (
              <li key={resource.uri}>
                <NavItemButton
                  label={resource.uri}
                  selected={isSelected("resource", resource.uri)}
                  onClick={() => onSelect({ kind: "resource", id: resource.uri })}
                  selectionId={`resource-${resource.uri}`}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </nav>
  );
}
