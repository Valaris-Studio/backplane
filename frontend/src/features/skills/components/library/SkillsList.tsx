// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  hasToolsets,
  type Skill,
  type SkillCatalogEntry,
  type SkillImportRequest,
  type SkillSource,
} from "@/types/skill";
import type { LibrarySelection } from "../../hooks/use-library-selection";
import {
  FOCUS_SEARCH_HOTKEY,
  useFocusSearchHotkey,
} from "../../hooks/use-focus-search-hotkey";
import {
  COLLAPSED_SECTION_ROWS,
  matchCatalog,
  matchSkills,
  matchSources,
  parseRepositoryQuery,
  skillListStatus,
  type LibraryRow,
  type LibrarySection,
  type LibrarySectionId,
  type SkillListStatus,
} from "./library-rows";
import { originKindOf } from "./skill-origin";
import { SkillOriginGlyph } from "./SkillOriginMark";
import { SourceNoteTooltip } from "./SourceNoteTooltip";

const SECTION_TITLE_KEY = {
  workspace: "skills.sections.workspace",
  catalog: "skills.sections.catalog",
  sources: "skills.sections.sources",
  repository: "skills.sections.importFromGithub",
} as const satisfies Record<LibrarySectionId, string>;

const STATUS_CHIP = {
  archived: {
    labelKey: "skills.archive.archivedBadge",
    helpKey: "skills.statusHelp.archived",
    variant: "outline",
  },
  proposed: {
    labelKey: "skills.status.proposed",
    helpKey: "skills.statusHelp.proposed",
    variant: "warning",
  },
  draft: {
    labelKey: "skills.status.draft",
    helpKey: "skills.statusHelp.draft",
    variant: "outline",
  },
  newDraft: {
    labelKey: "skills.list.status.newDraft",
    helpKey: "skills.statusHelp.newDraft",
    variant: "secondary",
  },
} as const satisfies Record<
  SkillListStatus,
  { labelKey: string; helpKey: string; variant: BadgeProps["variant"] }
>;

interface CatalogListing {
  entries: SkillCatalogEntry[];
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
}

interface SkillsListProps {
  skills: Skill[];
  skillsLoading: boolean;
  /** A workspace with no skills says so above the list, not inside it. */
  hideWorkspaceSection: boolean;
  catalog: CatalogListing;
  sources: SkillSource[];
  showArchived: boolean;
  onShowArchivedChange: (showArchived: boolean) => void;
  selection: LibrarySelection | null;
  onSelect: (selection: LibrarySelection) => void;
  canWriteSkills: boolean;
  onActivate: (catalogId: string) => void;
  activatePending: boolean;
  /** Absent when this person may not import: no import rows or buttons. */
  onImportFrom?: (request: SkillImportRequest) => void;
  /** Owned by the page, which returns focus here from the detail. */
  searchInputRef: RefObject<HTMLInputElement | null>;
  className?: string;
}

export function SkillsList({
  skills,
  skillsLoading,
  hideWorkspaceSection,
  catalog,
  sources,
  showArchived,
  onShowArchivedChange,
  selection,
  onSelect,
  canWriteSkills,
  onActivate,
  activatePending,
  onImportFrom,
  searchInputRef,
  className,
}: SkillsListProps) {
  const { t } = useTranslation();
  const listboxId = useId();
  const [query, setQuery] = useState("");
  const [expandedSections, setExpandedSections] = useState<LibrarySectionId[]>(
    [],
  );
  const [activeRowKey, setActiveRowKey] = useState<string | null>(null);

  useFocusSearchHotkey(searchInputRef);

  const hasQuery = query.trim() !== "";
  const mayImport = onImportFrom !== undefined;

  const sections = useMemo<LibrarySection[]>(() => {
    const isCollapsed = (id: LibrarySectionId) =>
      !hasQuery && !expandedSections.includes(id);

    const workspaceMatches = hideWorkspaceSection
      ? []
      : matchSkills(skills, query);
    const catalogMatches = matchCatalog(catalog.entries, skills, query);
    const sourceMatches = matchSources(sources, query);
    const repositoryRequest = mayImport ? parseRepositoryQuery(query) : null;

    return [
      { id: "workspace", matches: workspaceMatches, rows: workspaceMatches },
      {
        id: "catalog",
        matches: catalogMatches,
        rows: isCollapsed("catalog")
          ? catalogMatches
              .filter((row) => row.kind === "catalog" && !row.activatedCopy)
              .slice(0, COLLAPSED_SECTION_ROWS)
          : catalogMatches,
      },
      {
        id: "sources",
        matches: sourceMatches,
        rows: isCollapsed("sources")
          ? sourceMatches.slice(0, COLLAPSED_SECTION_ROWS)
          : sourceMatches,
      },
      {
        id: "repository",
        matches: [],
        rows: repositoryRequest
          ? [
              {
                kind: "repository",
                key: "repository",
                typedSource: query.trim(),
                request: repositoryRequest,
              },
            ]
          : [],
      },
    ];
  }, [
    skills,
    catalog.entries,
    sources,
    query,
    hasQuery,
    expandedSections,
    hideWorkspaceSection,
    mayImport,
  ]);

  const listedRows = sections.flatMap((section) => section.rows);
  // Resolved against what is listed now, so a row the query removed can never
  // stay active behind the reader's back.
  const activeRow = listedRows.find((row) => row.key === activeRowKey) ?? null;
  const optionId = (row: LibraryRow) => listboxId + "-" + row.key;

  const stillLoading = skillsLoading || catalog.isLoading;
  const nothingMatches =
    hasQuery && !stillLoading && listedRows.length === 0;
  const catalogIsEmpty =
    !hasQuery &&
    !catalog.isLoading &&
    !catalog.isError &&
    catalog.entries.length === 0;

  function isSelected(row: LibraryRow) {
    if (!selection) return false;
    switch (row.kind) {
      case "skill":
        return selection.kind === "skill" && selection.id === row.skill.slug;
      case "catalog":
        return (
          selection.kind === "catalog" &&
          selection.id === row.entry.catalog_id
        );
      case "source":
        return selection.kind === "source" && selection.id === row.source.id;
      case "repository":
        return false;
    }
  }

  function runPrimaryAction(row: LibraryRow) {
    switch (row.kind) {
      case "skill":
        return onSelect({ kind: "skill", id: row.skill.slug });
      case "catalog":
        return onSelect(
          row.activatedCopy
            ? { kind: "skill", id: row.activatedCopy.slug }
            : { kind: "catalog", id: row.entry.catalog_id },
        );
      case "source":
        return onSelect({ kind: "source", id: row.source.id });
      case "repository":
        return onImportFrom?.(row.request);
    }
  }

  function canActivate(row: LibraryRow) {
    return row.kind === "catalog" && !row.activatedCopy && canWriteSkills;
  }

  function runShortcutAction(row: LibraryRow) {
    if (row.kind === "catalog" && canActivate(row)) {
      if (!activatePending) onActivate(row.entry.catalog_id);
    } else if (row.kind === "source" && onImportFrom) {
      onImportFrom({ source: row.source.source, ref: row.source.ref });
    } else {
      runPrimaryAction(row);
    }
  }

  function moveActiveRow(target: "next" | "previous" | "first" | "last") {
    if (listedRows.length === 0) return;
    const lastIndex = listedRows.length - 1;
    const currentIndex = activeRow ? listedRows.indexOf(activeRow) : -1;
    const targetIndex = {
      first: 0,
      last: lastIndex,
      next: currentIndex === lastIndex ? 0 : currentIndex + 1,
      previous: currentIndex <= 0 ? lastIndex : currentIndex - 1,
    }[target];
    setActiveRowKey(listedRows[targetIndex]!.key);
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        return moveActiveRow("next");
      case "ArrowUp":
        event.preventDefault();
        return moveActiveRow("previous");
      case "Home":
        event.preventDefault();
        return moveActiveRow("first");
      case "End":
        event.preventDefault();
        return moveActiveRow("last");
      case "Enter":
        if (!activeRow) return;
        event.preventDefault();
        return event.ctrlKey || event.metaKey
          ? runShortcutAction(activeRow)
          : runPrimaryAction(activeRow);
      case "Escape":
        if (query !== "") {
          event.preventDefault();
          setQuery("");
        } else {
          event.currentTarget.blur();
        }
    }
  }

  function clearSearch() {
    setQuery("");
    searchInputRef.current?.focus();
  }

  function renderRow(row: LibraryRow) {
    const shared = {
      optionId: optionId(row),
      isActive: row === activeRow,
      isSelected: isSelected(row),
      onRun: () => runPrimaryAction(row),
    };
    switch (row.kind) {
      case "skill": {
        const status = skillListStatus(row.skill);
        const statusChipId = shared.optionId + "-status";
        return (
          <LibraryListRow
            key={row.key}
            {...shared}
            title={row.skill.name}
            titleMark={
              originKindOf(row.skill.origin) && (
                <SkillOriginGlyph origin={row.skill.origin} />
              )
            }
            description={row.skill.description}
            toolsets={hasToolsets(row.skill) ? row.skill.toolsets : []}
            // The chip sits beside the option, so the option names it.
            describedBy={status ? statusChipId : undefined}
            aside={
              status && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge
                      id={statusChipId}
                      variant={STATUS_CHIP[status].variant}
                      className="cursor-default"
                    >
                      {t(STATUS_CHIP[status].labelKey)}
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" variant="info" avoidCollisions>
                    {t(STATUS_CHIP[status].helpKey)}
                  </TooltipContent>
                </Tooltip>
              )
            }
          />
        );
      }
      case "catalog":
        return (
          <LibraryListRow
            key={row.key}
            {...shared}
            title={row.entry.name}
            description={row.entry.description}
            toolsets={hasToolsets(row.entry) ? (row.entry.toolsets ?? []) : []}
            aside={
              row.activatedCopy ? (
                <Badge variant="secondary">
                  {t("skills.catalog.activated")}
                </Badge>
              ) : (
                canActivate(row) && (
                  // A phone row has no room for it: the entry opens to a pane
                  // that carries the same button and says what it does.
                  <span className="hidden sm:contents">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={activatePending}
                          onClick={() => onActivate(row.entry.catalog_id)}
                        >
                          {t("skills.catalog.activate")}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent
                        side="bottom"
                        variant="info"
                        avoidCollisions
                      >
                        {t("skills.catalog.activateHelp")}
                      </TooltipContent>
                    </Tooltip>
                  </span>
                )
              )
            }
          />
        );
      case "source":
        return (
          <LibraryListRow
            key={row.key}
            {...shared}
            title={row.source.name}
            description={row.source.description}
            note={
              row.matchedHighlightName &&
              t("skills.sections.containsHighlight", {
                name: row.matchedHighlightName,
              })
            }
            aside={
              (row.source.note || onImportFrom) && (
                <>
                  {row.source.note && (
                    <SourceNoteTooltip note={row.source.note} />
                  )}
                  {onImportFrom && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="hidden sm:inline-flex"
                      // Every source row has one: the name says which.
                      aria-describedby={rowTitleIdOf(shared.optionId)}
                      onClick={() =>
                        onImportFrom({
                          source: row.source.source,
                          ref: row.source.ref,
                        })
                      }
                    >
                      {t("skills.import.source.browse")}
                    </Button>
                  )}
                </>
              )
            }
          />
        );
      case "repository":
        return (
          <LibraryListRow
            key={row.key}
            {...shared}
            title={t("skills.sections.lookIn", { source: row.typedSource })}
          />
        );
    }
  }

  return (
    <Card className={className}>
      <CardContent className="space-y-3 p-4">
        <div className="relative flex items-center">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-2.5 h-4 w-4 text-muted-foreground"
          />
          <Input
            ref={searchInputRef}
            type="search"
            role="combobox"
            aria-expanded
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeRow ? optionId(activeRow) : undefined}
            aria-label={t("skills.searchPlaceholder")}
            aria-keyshortcuts={FOCUS_SEARCH_HOTKEY}
            title={t("skills.search.shortcutHint")}
            placeholder={t("skills.searchPlaceholder")}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveRowKey(null);
            }}
            onKeyDown={handleSearchKeyDown}
            className="pl-8 pr-9 [&::-webkit-search-cancel-button]:hidden"
          />
          {query === "" && (
            <kbd
              aria-hidden
              className="pointer-events-none absolute right-2 hidden rounded-[var(--radius-cap)] border border-border px-1.5 text-[0.72rem] font-semibold text-muted-foreground sm:block"
            >
              {FOCUS_SEARCH_HOTKEY}
            </kbd>
          )}
        </div>

        {/* Visible to readers on purpose: the list GET is open to them; only
            archive-state CHANGES are write-gated. */}
        <Checkbox
          checked={showArchived}
          onCheckedChange={onShowArchivedChange}
          label={t("skills.archive.showArchived")}
        />

        <div
          id={listboxId}
          role="listbox"
          aria-label={t("a11y.skills.searchResults")}
          className="space-y-4"
        >
          {skillsLoading && !hideWorkspaceSection && <RowSkeletons />}

          {sections.map((section) => {
            if (section.id === "catalog" && catalog.isError) {
              return (
                <p
                  key={section.id}
                  className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground"
                >
                  {t("skills.sections.catalogLoadError")}
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0"
                    onClick={catalog.retry}
                  >
                    {t("skills.sections.tryAgain")}
                  </Button>
                </p>
              );
            }
            if (section.id === "catalog" && catalog.isLoading) {
              return <RowSkeletons key={section.id} />;
            }
            const showsEmptyCatalog = section.id === "catalog" && catalogIsEmpty;
            if (section.rows.length === 0 && !showsEmptyCatalog) return null;

            const total =
              section.id === "repository"
                ? section.rows.length
                : section.matches.length;
            const hiddenRows = total - section.rows.length;
            return (
              <LibraryListSection
                key={section.id}
                headingId={listboxId + "-heading-" + section.id}
                title={t(SECTION_TITLE_KEY[section.id])}
                // The repository row is an offer, not a count of anything.
                count={section.id === "repository" ? null : total}
              >
                {showsEmptyCatalog ? (
                  <p className="px-3 text-sm text-muted-foreground">
                    {t("skills.catalog.empty")}
                  </p>
                ) : (
                  <ul role="presentation" className="space-y-1">
                    {section.rows.map(renderRow)}
                  </ul>
                )}
                {hiddenRows > 0 && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto px-3 py-1"
                    onClick={() =>
                      setExpandedSections((expanded) => [
                        ...expanded,
                        section.id,
                      ])
                    }
                  >
                    {t("skills.sections.showAll", { total })}
                  </Button>
                )}
              </LibraryListSection>
            );
          })}
        </div>

        {nothingMatches && (
          <div className="space-y-2 rounded-[var(--radius-md)] border border-dashed border-border/70 px-4 py-6 text-center">
            <p className="break-words text-sm font-semibold text-foreground">
              {t("skills.search.noMatchTitle", { query: query.trim() })}
            </p>
            <p className="text-sm text-muted-foreground">
              {t("skills.search.noMatchBody")}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={clearSearch}
            >
              {t("skills.search.clear")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function RowSkeletons() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-14 w-full" />
    </div>
  );
}

function LibraryListSection({
  headingId,
  title,
  count,
  children,
}: {
  headingId: string;
  title: string;
  count: number | null;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-labelledby={headingId} className="space-y-1">
      <h3
        id={headingId}
        className="flex items-baseline gap-2 px-3 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-muted-foreground"
      >
        <span>{title}</span>
        {count !== null && (
          <span className="tabular-nums text-muted-foreground/70">{count}</span>
        )}
      </h3>
      {children}
    </div>
  );
}

function rowTitleIdOf(optionId: string) {
  return optionId + "-title";
}

function LibraryListRow({
  optionId,
  isActive,
  isSelected,
  onRun,
  title,
  titleMark,
  description,
  note,
  toolsets = [],
  describedBy,
  aside,
}: {
  optionId: string;
  isActive: boolean;
  isSelected: boolean;
  onRun: () => void;
  title: string;
  /** A small glyph before the title. */
  titleMark?: ReactNode;
  description?: string;
  note?: ReactNode;
  toolsets?: string[];
  describedBy?: string;
  aside?: ReactNode;
}) {
  const optionRef = useRef<HTMLDivElement>(null);

  // Focus stays in the search box, so nothing else brings a row reached with
  // the arrow keys into view.
  useEffect(() => {
    if (isActive) optionRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [isActive]);

  return (
    // The buttons sit beside the option, not inside it: an option's content
    // is read as its name and cannot hold controls of its own.
    <li
      role="presentation"
      className={cn(
        "flex items-start rounded-[var(--radius-md)] border transition-colors",
        isSelected
          ? "border-primary/40 bg-primary/5"
          : "border-transparent hover:bg-muted/60",
        isActive && "ring-2 ring-inset ring-ring/60",
      )}
    >
      <div
        ref={optionRef}
        id={optionId}
        role="option"
        aria-selected={isSelected}
        aria-describedby={describedBy}
        onClick={onRun}
        className="min-w-0 flex-1 cursor-pointer px-3 py-2"
      >
        <p className="flex items-start gap-1.5 text-sm font-medium text-foreground">
          {titleMark && <span className="flex h-5 items-center">{titleMark}</span>}
          <span id={rowTitleIdOf(optionId)} className="min-w-0 break-words">
            {title}
          </span>
        </p>
        {description && (
          <p className="line-clamp-2 text-xs text-muted-foreground">
            {description}
          </p>
        )}
        {note && (
          <p className="mt-0.5 text-xs font-medium text-foreground/80">{note}</p>
        )}
        {toolsets.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {toolsets.map((toolsetId) => (
              <Badge
                key={toolsetId}
                variant="secondary"
                data-testid="skill-toolset-chip"
              >
                {toolsetId}
              </Badge>
            ))}
          </div>
        )}
      </div>
      {aside && (
        <div className="flex shrink-0 items-center gap-2 py-2 pr-3">{aside}</div>
      )}
    </li>
  );
}
