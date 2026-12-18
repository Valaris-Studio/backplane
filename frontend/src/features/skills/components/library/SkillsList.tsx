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
import { Search, X } from "lucide-react";
import { Figure, StatusLabel, type LampKind } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/layout/EmptyState";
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

// Only a proposal waits on a person; a draft or an archived skill is quiet ink.
const STATUS_CHIP = {
  archived: {
    labelKey: "skills.archive.archivedBadge",
    helpKey: "skills.statusHelp.archived",
    lamp: "idle",
  },
  proposed: {
    labelKey: "skills.status.proposed",
    helpKey: "skills.statusHelp.proposed",
    lamp: "waiting",
  },
  draft: {
    labelKey: "skills.status.draft",
    helpKey: "skills.statusHelp.draft",
    lamp: "idle",
  },
  newDraft: {
    labelKey: "skills.list.status.newDraft",
    helpKey: "skills.statusHelp.newDraft",
    lamp: "idle",
  },
} as const satisfies Record<
  SkillListStatus,
  { labelKey: string; helpKey: string; lamp: LampKind }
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
  const resultsId = useId();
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
  const rowButtonId = (row: LibraryRow) => resultsId + "-" + row.key;
  // The offer to look in a repository is not a match, so it counts nothing.
  const matchCount = sections.reduce(
    (count, section) => count + section.matches.length,
    0,
  );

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
          clearSearch();
        } else {
          event.currentTarget.blur();
        }
    }
  }

  function clearSearch() {
    setQuery("");
    setActiveRowKey(null);
    searchInputRef.current?.focus();
  }

  function renderRow(row: LibraryRow) {
    const shared = {
      rowId: rowButtonId(row),
      isActive: row === activeRow,
      isSelected: isSelected(row),
      onRun: () => runPrimaryAction(row),
    };
    switch (row.kind) {
      case "skill": {
        const status = skillListStatus(row.skill);
        const statusChipId = shared.rowId + "-status";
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
            // The chip sits beside the row's button, so the button names it.
            describedBy={status ? statusChipId : undefined}
            aside={
              status && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span id={statusChipId} className="cursor-default text-small">
                      <StatusLabel kind={STATUS_CHIP[status].lamp}>
                        {t(STATUS_CHIP[status].labelKey)}
                      </StatusLabel>
                    </span>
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
                <StatusLabel kind="done" className="text-small">
                  {t("skills.catalog.activated")}
                </StatusLabel>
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
                      aria-describedby={shared.rowId}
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
    <div className={cn("min-w-0", className)}>
      <div className="space-y-3">
        <div className="relative flex items-center">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-2.5 h-4 w-4 text-muted-foreground"
          />
          <Input
            ref={searchInputRef}
            type="search"
            // ARIA 1.2 lets a searchbox name an active descendant inside the
            // region it controls, so the arrow keys drive the row buttons.
            aria-controls={resultsId}
            aria-activedescendant={activeRow ? rowButtonId(activeRow) : undefined}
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
            className="pl-[32px] pr-[40px] [&::-webkit-search-cancel-button]:hidden"
          />
          {query !== "" && !nothingMatches && (
            <button
              type="button"
              className="absolute right-0 inline-flex size-[36px] items-center justify-center rounded-sm text-ink-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:size-[44px]"
              aria-label={t("skills.search.clear")}
              onClick={clearSearch}
            >
              <X aria-hidden className="size-[16px]" />
            </button>
          )}
          {query === "" && (
            <kbd
              aria-hidden
              className="pointer-events-none absolute right-2 hidden rounded-sm border border-control px-1.5 font-data text-xs leading-[18px] text-ink-2 sm:block"
            >
              {FOCUS_SEARCH_HOTKEY}
            </kbd>
          )}
        </div>

        {/* Visible to readers on purpose: the list GET is open to them; only
            archive-state CHANGES are write-gated. */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Checkbox
            checked={showArchived}
            onCheckedChange={onShowArchivedChange}
            label={t("skills.archive.showArchived")}
          />
          {hasQuery && !stillLoading && !catalog.isError && (
            <span aria-hidden className="text-small text-ink-2">
              {t("skills.search.resultCount", { count: matchCount })}
            </span>
          )}
        </div>

        <ResultCountAnnouncer
          query={query.trim()}
          matchCount={matchCount}
          settled={!stillLoading}
        />

        <div
          id={resultsId}
          role="group"
          aria-label={t("a11y.skills.searchResults")}
          className="space-y-6 pt-2"
        >
          {skillsLoading && !hideWorkspaceSection && <RowSkeletons />}

          {sections.map((section) => {
            if (section.id === "catalog" && catalog.isError) {
              return (
                <EmptyState
                  key={section.id}
                  variant="error"
                  headingLevel={3}
                  title={t("skills.sections.catalogLoadError")}
                  description={t("skills.sections.catalogLoadErrorHint")}
                  onRetry={catalog.retry}
                  className="px-3 py-4"
                />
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
                headingId={resultsId + "-heading-" + section.id}
                title={t(SECTION_TITLE_KEY[section.id])}
                // The repository row is an offer, not a count of anything.
                count={section.id === "repository" ? null : total}
              >
                {showsEmptyCatalog ? (
                  <p className="px-3 py-2.5 text-body text-ink-2">
                    {t("skills.catalog.empty")}
                  </p>
                ) : (
                  <ul role="list">{section.rows.map(renderRow)}</ul>
                )}
                {hiddenRows > 0 && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto min-h-[44px] px-3 py-1.5 font-semibold text-foreground underline decoration-control underline-offset-4 hover:decoration-foreground"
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
          <EmptyState
            headingLevel={3}
            title={<span className="break-words">{t("skills.search.noMatchTitle", { query: query.trim() })}</span>}
            description={t("skills.search.noMatchBody")}
            action={
              <Button type="button" variant="outline" onClick={clearSearch}>
                {t("skills.search.clear")}
              </Button>
            }
            className="border-t border-border py-4"
          />
        )}
      </div>
    </div>
  );
}

function RowSkeletons() {
  const { t } = useTranslation();
  return (
    <SkeletonRegion label={t("skills.sections.loading")} className="border-t border-border">
      {[0, 1].map((row) => (
        <div key={row} className="space-y-2 border-b border-border px-3 py-3">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-64 max-w-full" />
        </div>
      ))}
    </SkeletonRegion>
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
    <div role="group" aria-labelledby={headingId}>
      <h3
        id={headingId}
        className="flex items-baseline gap-2.5 border-b border-border px-3 pb-2.5 font-display text-section font-semibold text-foreground"
      >
        <span>{title}</span>
        {count !== null && (
          <Figure className="text-figure font-normal text-muted-foreground">{count}</Figure>
        )}
      </h3>
      {children}
    </div>
  );
}

// How long typing must pause before the new count is spoken.
const RESULT_ANNOUNCE_DELAY_MS = 1400;

/**
 * One persistent live region that speaks how many entries match once typing
 * settles. It is cleared at each change, so a repeated count is spoken again.
 */
function ResultCountAnnouncer({
  query,
  matchCount,
  settled,
}: {
  query: string;
  matchCount: number;
  /** False while a section is still loading and the count would be short. */
  settled: boolean;
}) {
  const { t } = useTranslation();
  const [message, setMessage] = useState("");
  const announcedQuery = useRef(query);
  const latest = useRef({ matchCount, settled });
  latest.current = { matchCount, settled };

  useEffect(() => {
    if (announcedQuery.current === query) return;
    announcedQuery.current = query;
    setMessage("");
    const timer = window.setTimeout(() => {
      if (!latest.current.settled) return;
      setMessage(
        t("skills.search.resultCount", { count: latest.current.matchCount }),
      );
    }, RESULT_ANNOUNCE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [query, t]);

  return (
    <p role="status" data-testid="skills-result-count" className="sr-only">
      {message}
    </p>
  );
}

function LibraryListRow({
  rowId,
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
  rowId: string;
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
  const rowButtonRef = useRef<HTMLButtonElement>(null);
  const detailsId = rowId + "-details";
  const hasDetails = Boolean(description || note || toolsets.length > 0);
  const buttonDescription =
    [hasDetails && detailsId, describedBy].filter(Boolean).join(" ") || undefined;

  // The arrow keys leave focus in the search box, so nothing else brings the
  // row they reach into view.
  useEffect(() => {
    if (isActive) rowButtonRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [isActive]);

  return (
    <li
      // Selection reads by the 3:1 boundary, the fill and the title's weight, never by hue alone.
      className={cn(
        "flex min-h-[44px] items-start border-b border-border transition-colors duration-150 ease-out",
        isSelected
          ? "bg-surface-2 shadow-[inset_0_0_0_1px_var(--color-control)]"
          : "hover:bg-surface-1",
        isActive && "outline-2 -outline-offset-2 outline-ring",
      )}
    >
      <div className="relative min-w-0 flex-1 px-3 py-2.5">
        {/* Named by its title alone; its ::after stretches the hit area over
            the whole text column, and the row's other controls sit beside it. */}
        <button
          ref={rowButtonRef}
          id={rowId}
          type="button"
          aria-current={isSelected ? "true" : undefined}
          aria-describedby={buttonDescription}
          onClick={onRun}
          className={cn(
            "flex w-full items-start gap-1.5 text-left text-row text-foreground after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring",
            isSelected ? "font-bold" : "font-semibold",
          )}
        >
          {titleMark && <span className="flex h-5 items-center text-ink-2">{titleMark}</span>}
          <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
        </button>
        {hasDetails && (
          <div id={detailsId}>
            {description && (
              <p className="mt-0.5 line-clamp-2 text-small text-ink-2">
                {description}
              </p>
            )}
            {note && (
              <p className="mt-0.5 text-small font-medium text-foreground">{note}</p>
            )}
            {toolsets.length > 0 && (
              <p className="mt-1 flex flex-wrap gap-x-2 font-data text-figure text-muted-foreground">
                {toolsets.map((toolsetId, index) => (
                  <span key={toolsetId} className="inline-flex min-w-0 gap-x-2 [overflow-wrap:anywhere]">
                    {index > 0 && <span aria-hidden>·</span>}
                    <span data-testid="skill-toolset-chip">{toolsetId}</span>
                  </span>
                ))}
              </p>
            )}
          </div>
        )}
      </div>
      {aside && (
        <div className="flex shrink-0 items-center gap-2 py-2.5 pr-3">{aside}</div>
      )}
    </li>
  );
}
