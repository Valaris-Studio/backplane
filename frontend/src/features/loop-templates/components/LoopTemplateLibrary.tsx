// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Archive, Copy, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/layout/EmptyState";
import {
  Figure,
  Row,
  RowList,
  SectionHeading,
  StatusLabel,
  type LampKind,
} from "@/components/signal";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useWorkspaceAdmin } from "@/hooks/useWorkspaceAdmin";
import {
  LOOP_TEMPLATE_SORTS,
  type LoopTemplateSort,
  type LoopTemplateSummary,
} from "../api/loop-templates";
import {
  useCreateLoopTemplate,
  useDuplicateLoopTemplate,
  useLoopTemplateList,
} from "../hooks/useLoopTemplateList";
import {
  LoopTemplateDuplicateDialog,
  type DuplicateChoice,
} from "./LoopTemplateDuplicateDialog";
import { ArchiveTemplateDialog } from "./ArchiveTemplateDialog";
import { TemplateWhen } from "./TemplateWhen";
import { resolveApiErrorMessage } from "@/lib/localized-errors";

// A new draft needs a slug and a name up front (the P1 create schema requires
// both, min_length=1). The slug is disambiguated by timestamp so clicking
// "New" twice doesn't 409 on a duplicate slug.
function newDraftBody(untitled: string) {
  return {
    slug: `untitled-loop-${Date.now().toString(36)}`,
    name: untitled,
  };
}

type SectionKey = "system" | "workspace";

// Never published reads as incomplete; published with a pending draft waits on
// the person to publish it; anything else is settled.
function templateState(template: LoopTemplateSummary): {
  kind: LampKind;
  labelKey: string;
} {
  if (template.is_draft) {
    return { kind: "idle", labelKey: "loopTemplates.library.draft" };
  }
  if (template.has_unpublished_changes) {
    return { kind: "waiting", labelKey: "loopTemplates.detail.unpublished" };
  }
  return { kind: "done", labelKey: "loopTemplates.library.published" };
}

// The row is drawn on its main target: the name's link stretches over the
// facts, and the actions sit above that overlay, beside it rather than inside.
const ROW_LINK =
  "rounded-sm text-row font-semibold text-foreground after:absolute after:inset-0 after:content-[''] hover:underline hover:decoration-control hover:underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

interface TemplateRowProps {
  slug: string;
  template: LoopTemplateSummary;
  isAdmin: boolean;
  onDuplicate: () => void;
  onArchive: () => void;
}

function TemplateRow({
  slug,
  template,
  isAdmin,
  onDuplicate,
  onArchive,
}: TemplateRowProps) {
  const { t } = useTranslation();
  const { emoji, tagline } = template.profile ?? {};
  const state = templateState(template);

  return (
    <Row
      data-testid={`loop-template-row-${template.id}`}
      className="relative grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[18px] py-[10px]"
    >
      <div className="grid min-w-0 gap-y-[6px] xl:grid-cols-[minmax(0,1fr)_minmax(0,11rem)_3.5rem_6.5rem_minmax(0,10rem)] xl:items-center xl:gap-x-[18px]">
        <div className="flex min-w-0 items-start gap-[10px]">
          {/* The emoji is the template's own data; a template without one keeps the
              empty slot so names still line up, and gets no glyph invented for it. */}
          <span aria-hidden="true" className="w-[20px] shrink-0 text-center text-[16px] leading-[19px]">
            {emoji}
          </span>
          <div className="min-w-0">
            <Link to={`/${slug}/runner/loops/${template.id}`} className={ROW_LINK}>
              {template.name}
            </Link>
            {tagline && (
              <p className="mt-[2px] line-clamp-2 text-small text-ink-2">{tagline}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[2px] pl-[30px] text-small text-ink-2 xl:contents">
          <span
            data-testid={template.is_draft ? "loop-template-draft-badge" : undefined}
            className="text-small"
          >
            <StatusLabel kind={state.kind}>{t(state.labelKey)}</StatusLabel>
          </span>
          <Figure className="text-figure text-foreground">
            {t("loopTemplates.versions.versionLabel", { version: template.version })}
          </Figure>
          <span>
            {t("loopTemplates.library.boardsUsing", { count: template.boards_using })}
          </span>
          <span>
            {template.last_used_at ? (
              <TemplateWhen
                at={template.last_used_at}
                phrase={(when) => t("loopTemplates.library.lastUsed", { when })}
              />
            ) : null}
          </span>
        </div>
      </div>

      {isAdmin && (
        // A fixed width on wide screens keeps every row's fact columns aligned,
        // whether or not the row offers Archive.
        <div className="relative flex items-center justify-end gap-[6px] xl:w-[12.5rem]">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onDuplicate}
            aria-label={t("loopTemplates.library.duplicateNamed", { name: template.name })}
            data-testid={`loop-template-duplicate-${template.id}`}
          >
            <Copy aria-hidden="true" />
            <span className="max-sm:sr-only">{t("loopTemplates.library.duplicate")}</span>
          </Button>
          {/* System templates are code-defined: there is no row to archive. */}
          {!template.is_system && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onArchive}
              aria-label={t("loopTemplates.library.archiveNamed", { name: template.name })}
              data-testid={`loop-template-archive-${template.id}`}
            >
              <Archive aria-hidden="true" />
              <span className="max-sm:sr-only">{t("loopTemplates.library.archive")}</span>
            </Button>
          )}
        </div>
      )}
    </Row>
  );
}

function LibraryLoading() {
  return (
    <SkeletonRegion className="grid gap-y-[28px]">
      {[0, 1].map((section) => (
        <div key={section} className="grid">
          <Skeleton className="mb-[10px] h-[24px] w-[12rem]" />
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex min-h-[56px] items-center gap-[18px] border-b border-border">
              <Skeleton className="h-[16px] w-[40%]" />
              <Skeleton className="ml-auto h-[14px] w-[20%]" />
            </div>
          ))}
        </div>
      ))}
    </SkeletonRegion>
  );
}

export function LoopTemplateLibrary() {
  const { slug = "" } = useParams();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { isAdmin } = useWorkspaceAdmin(slug);

  const sortLabelId = useId();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<LoopTemplateSort>("name");
  const debouncedSearch = useDebouncedValue(search);

  const { data, isLoading, isError, refetch, isFetching } = useLoopTemplateList(slug, {
    q: debouncedSearch || undefined,
    sort,
  });
  const duplicate = useDuplicateLoopTemplate(slug);
  const create = useCreateLoopTemplate(slug);
  // The template being forked, held while the name prompt is open.
  const [duplicating, setDuplicating] = useState<LoopTemplateSummary | null>(
    null,
  );
  // The template pending archive, held while the confirm dialog is open.
  const [archiving, setArchiving] = useState<LoopTemplateSummary | null>(
    null,
  );

  const templates = data?.templates ?? [];
  const system = templates.filter((tpl) => tpl.is_system);
  const mine = templates.filter((tpl) => !tpl.is_system);
  const searchMatchedNothing =
    !!debouncedSearch && !!data && templates.length === 0;

  function openTemplate(ref: string) {
    navigate(`/${slug}/runner/loops/${ref}`);
  }

  function handleDuplicateConfirmed(choice: DuplicateChoice) {
    if (!duplicating) return;
    duplicate.mutate(
      { ref: duplicating.id, ...choice },
      {
        onSuccess: (created) => {
          setDuplicating(null);
          openTemplate(created.id);
        },
      },
    );
  }

  function handleCreate() {
    create.mutate(newDraftBody(t("loopTemplates.library.untitled")), {
      onSuccess: (created) => openTemplate(created.id),
    });
  }

  function renderSection(key: SectionKey, rows: LoopTemplateSummary[]) {
    const headingId = `loop-template-section-${key}-heading`;
    return (
      <section
        data-testid={`loop-template-section-${key}`}
        aria-labelledby={headingId}
        className="grid"
      >
        <SectionHeading
          id={headingId}
          title={t(`loopTemplates.library.sections.${key}`)}
          count={rows.length}
        />
        {rows.length === 0 ? (
          <div
            data-testid={`loop-template-empty-${key}`}
            className="grid max-w-[60ch] gap-[2px] py-[14px] text-body"
          >
            <p className="font-semibold text-foreground">
              {t(`loopTemplates.library.empty.${key}.title`)}
            </p>
            <p className="text-ink-2">
              {t(`loopTemplates.library.empty.${key}.description`)}
            </p>
          </div>
        ) : (
          <RowList
            data-testid={`loop-template-list-${key}`}
            aria-labelledby={headingId}
          >
            {rows.map((template) => (
              <TemplateRow
                key={template.id}
                slug={slug}
                template={template}
                isAdmin={isAdmin}
                onDuplicate={() => setDuplicating(template)}
                onArchive={() => setArchiving(template)}
              />
            ))}
          </RowList>
        )}
      </section>
    );
  }

  function renderBody() {
    if (isLoading) return <LibraryLoading />;
    if (isError && !data) {
      return (
        <div role="alert">
          <EmptyState
            className="py-[16px]"
            title={t("loopTemplates.library.loadFailedTitle")}
            description={t("loopTemplates.library.loadFailedHint")}
            action={
              <Button
                type="button"
                variant="outline"
                disabled={isFetching}
                onClick={() => void refetch()}
              >
                {t("loopTemplates.library.retry")}
              </Button>
            }
          />
        </div>
      );
    }
    if (searchMatchedNothing) {
      return (
        <div data-testid="loop-template-no-match">
          <EmptyState
            className="py-[16px]"
            title={t("loopTemplates.library.noMatch", { query: debouncedSearch })}
            description={t("loopTemplates.library.noMatchHint")}
            action={
              <Button type="button" variant="outline" onClick={() => setSearch("")}>
                {t("loopTemplates.library.clearSearch")}
              </Button>
            }
          />
        </div>
      );
    }
    return (
      <>
        {renderSection("system", system)}
        {renderSection("workspace", mine)}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-[28px] pb-[24px]">
      <div className="flex flex-wrap items-center gap-[8px]">
        <div className="relative min-w-[12rem] max-w-[26rem] flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-[10px] top-1/2 size-[16px] -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("loopTemplates.library.searchPlaceholder")}
            aria-label={t("loopTemplates.library.searchPlaceholder")}
            data-testid="loop-template-search"
            className="pl-[34px]"
          />
        </div>

        {/* Named "Sort by"; the Select primitive adds the order it shows after it. */}
        <span id={sortLabelId} className="sr-only">
          {t("loopTemplates.library.sortBy")}
        </span>
        <Select
          value={sort}
          onValueChange={(value) => setSort(value as LoopTemplateSort)}
        >
          <SelectTrigger
            data-testid="loop-template-sort"
            aria-labelledby={sortLabelId}
            className="w-[12rem]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LOOP_TEMPLATE_SORTS.map((option) => (
              <SelectItem key={option} value={option}>
                {t(`loopTemplates.library.sort.${option}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {isAdmin && (
          <Button
            type="button"
            onClick={handleCreate}
            disabled={create.isPending}
            data-testid="loop-template-new"
            className="sm:ml-auto"
          >
            <Plus aria-hidden="true" />
            {t("loopTemplates.library.newTemplate")}
          </Button>
        )}
      </div>

      {duplicate.isError && (
        <p
          role="alert"
          data-testid="loop-template-duplicate-error"
          className="text-body text-failure"
        >
          {resolveApiErrorMessage(duplicate.error, t, i18n, {
            fallbackKey: "loopTemplates.library.duplicateFailed",
          })}
        </p>
      )}

      {renderBody()}

      <LoopTemplateDuplicateDialog
        open={duplicating !== null}
        onOpenChange={(next) => {
          if (!next) setDuplicating(null);
        }}
        sourceName={duplicating?.name ?? ""}
        pending={duplicate.isPending}
        onConfirm={handleDuplicateConfirmed}
      />

      <ArchiveTemplateDialog
        slug={slug}
        target={
          archiving ? { ref: archiving.id, name: archiving.name } : null
        }
        onClose={() => setArchiving(null)}
      />
    </div>
  );
}
