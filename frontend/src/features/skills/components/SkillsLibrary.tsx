// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, CircleHelp, Download, GraduationCap } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState } from "@/components/layout/EmptyState";
import { badgeVariants } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { skillKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import type { SkillImportRequest } from "@/types/skill";
import { useSkillSources } from "../api/use-skill-import";
import {
  useActivateCatalogSkill,
  useSkillCatalog,
  useSkills,
} from "../api/use-skills";
import { useCanImportSkills } from "../hooks/use-can-import-skills";
import { useCanWriteSkills } from "../hooks/use-can-write-skills";
import {
  useLibrarySelection,
  type LibrarySelection,
} from "../hooks/use-library-selection";
import { useSkillsGuideState } from "../hooks/use-skills-guide-state";
import { SkillEditorDialog } from "./SkillEditorDialog";
import { SkillsGuidePanel } from "./SkillsGuidePanel";
import { CatalogEntryDetail } from "./library/CatalogEntryDetail";
import { SkillDetailPane } from "./library/SkillDetailPane";
import { SkillSourceDetail } from "./library/SkillSourceDetail";
import { SkillsList } from "./library/SkillsList";
import { findActivatedCopy } from "./library/library-rows";

// An import with no repository named yet: the dialog opens on its first step.
const IMPORT_WITHOUT_SOURCE: SkillImportRequest = { source: "", ref: null };

// Below Tailwind's `lg` the list and the detail replace each other. A
// max-width query, so a browser that answers no media query reads as wide.
const LIST_OR_DETAIL_QUERY = "(max-width: 1023.98px)";

function showsListOrDetail() {
  return window.matchMedia?.(LIST_OR_DETAIL_QUERY).matches ?? false;
}

type FocusAfterSelection = "detail-heading" | "search";

interface SkillsLibraryProps {
  /** Starts an import. The library only reports the request: whoever mounts
   * it owns the import dialog. Without it the library offers no import. */
  onImportFrom?: (request: SkillImportRequest) => void;
}

export function SkillsLibrary({ onImportFrom }: SkillsLibraryProps) {
  const { slug = "" } = useParams();
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const [showArchived, setShowArchived] = useState(false);
  const [createSkillOpen, setCreateSkillOpen] = useState(false);
  const { selection, select } = useLibrarySelection();
  const queryClient = useQueryClient();
  const browseRegionRef = useRef<HTMLDivElement>(null);
  const guideButtonRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  // Where focus goes once the next selection has rendered: on a phone the
  // control that made it has just been hidden.
  const focusAfterSelection = useRef<FocusAfterSelection | null>(null);

  useEffect(() => {
    const target = focusAfterSelection.current;
    focusAfterSelection.current = null;
    if (target === "search") searchInputRef.current?.focus();
    // Every detail view opens with its name as its first h2.
    if (target === "detail-heading")
      detailRef.current?.querySelector<HTMLElement>("h2")?.focus();
  }, [selection]);

  function selectFromList(next: LibrarySelection) {
    if (showsListOrDetail()) focusAfterSelection.current = "detail-heading";
    select(next);
  }

  function backToList() {
    focusAfterSelection.current = "search";
    select(null);
  }

  // The skill's last draft was discarded elsewhere: every read of it answers
  // 404, and the next list leaves it out.
  const forgetEmptiedSkill = useCallback(() => {
    select(null);
    for (const listKey of [skillKeys.all(slug), skillKeys.archivedList(slug)]) {
      void queryClient.invalidateQueries({ queryKey: listKey, exact: true });
    }
  }, [queryClient, select, slug]);

  const skillsQuery = useSkills(slug, { includeArchived: showArchived });
  const catalogQuery = useSkillCatalog(slug);
  const sourcesQuery = useSkillSources(slug);
  const activateSkill = useActivateCatalogSkill(slug);
  // Without write access the library stays read-only: gating the controls
  // means the request is never even sent.
  const { canWriteSkills, isLoading: writeRightsLoading } =
    useCanWriteSkills(slug);
  const { canImportSkills, isLoading: importRightsLoading } =
    useCanImportSkills(slug);
  const startImport = canImportSkills ? onImportFrom : undefined;

  const skills = useMemo(
    () => skillsQuery.data?.skills ?? [],
    [skillsQuery.data],
  );
  // From the list's own flag: a proposal on an older version still waits
  // when a newer draft came after it.
  const skillsAwaitingReview = skills.filter(
    (skill) => skill.has_pending_proposal,
  ).length;
  const catalogEntries = useMemo(
    () => catalogQuery.data?.entries ?? [],
    [catalogQuery.data],
  );
  // A failed or missing sources route and an instance with import turned off
  // look the same here: no suggestions.
  const sources = useMemo(
    () =>
      sourcesQuery.data?.import_enabled ? (sourcesQuery.data.sources ?? []) : [],
    [sourcesQuery.data],
  );

  // Selection resolves against the UNFILTERED lists so the detail pane
  // survives a search that filters the selected row out of view.
  const selectedEntry =
    selection?.kind === "catalog"
      ? (catalogEntries.find((entry) => entry.catalog_id === selection.id) ??
        null)
      : null;
  // A link to a catalog entry that has since been activated lands on the
  // workspace copy, the only one of the two with content to read.
  const selectedSkill =
    selection?.kind === "skill"
      ? (skills.find((skill) => skill.slug === selection.id) ?? null)
      : selectedEntry
        ? findActivatedCopy(skills, selectedEntry.catalog_id)
        : null;
  const selectedSource =
    selection?.kind === "source"
      ? (sources.find((source) => source.id === selection.id) ?? null)
      : null;
  // A link naming something that is gone falls back to the list.
  const hasSelection = Boolean(selectedSkill || selectedEntry || selectedSource);

  const libraryIsEmpty = !skillsQuery.isLoading && skills.length === 0;
  // The guide opens itself only where there is nothing else to read. Collapsed
  // while the list loads, so a workspace with skills never flashes it open.
  // The header button and the panel must agree on this default, or the
  // button's first click appears to do nothing.
  const guideDefaultState = libraryIsEmpty ? "expanded" : "collapsed";
  const guide = useSkillsGuideState(slug, guideDefaultState);
  // What the empty state says and offers depends on the person's rights, so
  // it waits for them rather than flashing the reader's version at an admin.
  const rightsLoading = writeRightsLoading || importRightsLoading;
  const hasRowsToBrowse =
    catalogEntries.length > 0 || sources.length > 0 || catalogQuery.isError;

  function scrollToBrowseRegion() {
    browseRegionRef.current?.scrollIntoView?.({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "start",
    });
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("skills.title")}
        // A node, not a string: PageHeader turns a string that does not fit
        // into a marquee, and this sentence has to be readable at rest.
        description={<>{t("skills.subtitle")}</>}
        actions={
          <>
            {/* In the action row, which a pill fits without growing: under
                the subtitle it would push the page down once the list loads. */}
            {skillsAwaitingReview > 0 && (
              <Link
                to={`/${slug}/approvals`}
                className={cn(
                  badgeVariants({ variant: "warning" }),
                  "hover:bg-warning/35 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                )}
              >
                {t("skills.list.waitingForReview", {
                  count: skillsAwaitingReview,
                })}
              </Link>
            )}
            <Button
              ref={guideButtonRef}
              type="button"
              variant="ghost"
              onClick={guide.toggle}
            >
              <CircleHelp aria-hidden />
              {t("skills.guide.open")}
            </Button>
            {startImport && (
              <Button
                type="button"
                variant="outline"
                onClick={() => startImport(IMPORT_WITHOUT_SOURCE)}
              >
                <Download aria-hidden />
                {t("skills.import.action")}
              </Button>
            )}
            {canWriteSkills && (
              <Button type="button" onClick={() => setCreateSkillOpen(true)}>
                {t("skills.authoring.newSkill")}
              </Button>
            )}
          </>
        }
      />

      <SkillsGuidePanel
        workspaceSlug={slug}
        defaultState={guideDefaultState}
        selectedSkillSlug={selectedSkill?.slug ?? null}
        onDismissed={() => guideButtonRef.current?.focus()}
      />

      {libraryIsEmpty &&
        (rightsLoading ? (
          <Skeleton className="h-72 w-full" />
        ) : (
          <EmptyState
            icon={GraduationCap}
            title={t("skills.empty.title")}
            description={
              canWriteSkills
                ? t("skills.empty.description")
                : startImport
                  ? t("skills.empty.descriptionImportOnly")
                  : t("skills.empty.descriptionReader")
            }
            action={
              (canWriteSkills || startImport) && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {canWriteSkills && catalogEntries.length > 0 && (
                      <Button type="button" onClick={scrollToBrowseRegion}>
                        {t("skills.empty.browseCatalog")}
                      </Button>
                    )}
                    {startImport && (
                      <Button
                        type="button"
                        variant={canWriteSkills ? "outline" : "default"}
                        onClick={() => startImport(IMPORT_WITHOUT_SOURCE)}
                      >
                        {t("skills.empty.importFromGithub")}
                      </Button>
                    )}
                  </div>
                  {!canWriteSkills && (
                    <p className="text-sm text-muted-foreground">
                      {t("skills.empty.needsPublisher")}
                    </p>
                  )}
                </div>
              )
            }
          />
        ))}

      {(!libraryIsEmpty || hasRowsToBrowse) && (
        <div
          ref={browseRegionRef}
          className="grid scroll-mt-4 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
        >
          {/* Hidden with CSS, never unmounted: a wide screen shows both panes,
              and the search and its expanded sections survive a selection. */}
          <SkillsList
            className={cn(hasSelection && "hidden lg:block")}
            skills={skills}
            skillsLoading={skillsQuery.isLoading}
            hideWorkspaceSection={libraryIsEmpty}
            catalog={{
              entries: catalogEntries,
              isLoading: catalogQuery.isLoading,
              isError: catalogQuery.isError,
              retry: () => void catalogQuery.refetch(),
            }}
            sources={sources}
            showArchived={showArchived}
            onShowArchivedChange={setShowArchived}
            selection={selection}
            onSelect={selectFromList}
            searchInputRef={searchInputRef}
            canWriteSkills={canWriteSkills}
            onActivate={(catalogId) => activateSkill.mutate(catalogId)}
            activatePending={activateSkill.isPending}
            onImportFrom={startImport}
          />

          <Card className={cn(!hasSelection && "hidden lg:block")}>
            <CardContent ref={detailRef} className="space-y-4 p-4">
              {hasSelection && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-2 lg:hidden"
                  onClick={backToList}
                >
                  <ArrowLeft aria-hidden />
                  {t("skills.list.backToSkills")}
                </Button>
              )}
              {selectedSkill ? (
                <SkillDetailPane
                  // Keyed so an open diff, a restore outcome or a half-opened
                  // editor never follows the selection to another skill.
                  key={selectedSkill.slug}
                  slug={slug}
                  skill={selectedSkill}
                  canWriteSkills={canWriteSkills}
                  canImportSkills={canImportSkills}
                  onImportFrom={startImport}
                  onGone={forgetEmptiedSkill}
                />
              ) : selectedEntry ? (
                <CatalogEntryDetail
                  entry={selectedEntry}
                  canWriteSkills={canWriteSkills}
                  onActivate={() =>
                    activateSkill.mutate(selectedEntry.catalog_id)
                  }
                  activatePending={activateSkill.isPending}
                />
              ) : selectedSource ? (
                <SkillSourceDetail
                  source={selectedSource}
                  onBrowse={
                    startImport &&
                    (() =>
                      startImport({
                        source: selectedSource.source,
                        ref: selectedSource.ref,
                      }))
                  }
                />
              ) : (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  {t("skills.detail.selectPrompt")}
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {canWriteSkills && createSkillOpen && (
        <SkillEditorDialog
          slug={slug}
          mode="create-skill"
          onClose={() => setCreateSkillOpen(false)}
        />
      )}
    </div>
  );
}
