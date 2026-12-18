// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { toast } from "sonner";
import { resolveApiErrorMessage } from "@/lib/localized-errors";
import { isApiError } from "@/lib/api-error";
import {
  DndContext,
  DragOverlay,
  pointerWithin,
  useDraggable,
  useDroppable,
  type DragEndEvent,
  type DragStartEvent,
  PointerSensor,
  useSensor,
  useSensors,
  type Modifier,
} from "@dnd-kit/core";
import {
  ChevronRight,
  Download,
  FileText,
  FolderClosed,
  FolderOpen,
  MoreHorizontal,
  Plus,
} from "lucide-react";
import { CreateFolderDialog } from "./CreateFolderDialog";
import { FileUploadButton } from "./FileUploadButton";
import { ResourceEditor } from "./ResourceEditor";
import { ResourceGrid } from "./ResourceGrid";
import { ResourceToolbar, type ViewMode } from "./ResourceToolbar";
import { MoveDialog } from "./MoveDialog";
import {
  useDeleteResource,
  useDownloadUrl,
  usePreviewDownloadUrl,
  useResourceDetail,
  useResources,
  useTags,
  useUpdateResource,
} from "../api/use-resources";
import {
  resourceItemDomId,
  useResourceDestination,
  useResourceView,
} from "../hooks/use-resource-destination";
import { ContextLink } from "@/components/shared/ContextLink";
import { useReturnNavigation } from "@/providers/ReturnNavigationProvider";
import { FrozenActionTooltip } from "@/features/kanban/components/FrozenActionTooltip";
import { EmptyState } from "@/components/layout/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { Figure } from "@/components/signal";
import { formatByteFigure, formatExactDateTime, formatWhen } from "@/lib/format";
import { resourceDragAccessibility } from "../utils/drag-announcements";
import { ResourceActionsMenu, ResourceTagWords } from "./ResourceActionsMenu";
import { cn } from "@/lib/utils";
import type { Resource, ResourceSearchParams } from "@/types/resource";

const snapToPointer: Modifier = ({ activatorEvent, draggingNodeRect, transform }) => {
  if (activatorEvent instanceof PointerEvent && draggingNodeRect) {
    const offsetX = activatorEvent.clientX - draggingNodeRect.left;
    const offsetY = activatorEvent.clientY - draggingNodeRect.top;
    return {
      ...transform,
      x: transform.x + offsetX - 16,
      y: transform.y + offsetY - 16,
    };
  }
  return transform;
};

interface Breadcrumb {
  id: string | null;
  name: string;
}

interface ResourceListProps {
  slug: string;
  boardId?: string;
  /** Board tab only — the workspace resources page has no board to freeze. */
  isFrozen?: boolean;
}

// --- Inline editable name ---
function InlineEditName({
  resource,
  onRename,
}: {
  resource: Resource;
  onRename: (id: string, name: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(resource.name);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      const value = inputRef.current.value;
      const dotIndex = value.lastIndexOf(".");
      inputRef.current.setSelectionRange(0, dotIndex > 0 ? dotIndex : value.length);
    }
  }, [editing]);

  function handleSubmit() {
    const trimmed = name.trim();
    if (trimmed && trimmed !== resource.name) {
      onRename(resource.id, trimmed);
    }
    setEditing(false);
  }

  if (editing) {
    return (
      <Input
        ref={inputRef}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={handleSubmit}
        onKeyDown={(e) => {
          if (e.key === "Enter") handleSubmit();
          if (e.key === "Escape") {
            setName(resource.name);
            setEditing(false);
          }
        }}
        className="h-7 text-body"
        // The field sits inside the row link; a click in it must not follow it.
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      />
    );
  }

  return (
    <span
      onDoubleClick={(e) => {
        e.stopPropagation();
        setEditing(true);
      }}
      className="cursor-default truncate"
    >
      {resource.name}
    </span>
  );
}

// --- Draggable resource row ---
// Pointer listeners only. The list has no keyboard drag sensor (keyboard moves go through
// "Move to…"), so dnd-kit's attributes would only turn the row into a role="button" tab
// stop wrapping its own link and actions.
function DraggableResourceRow({
  resource,
  children,
}: {
  resource: Resource;
  children: React.ReactNode;
}) {
  const { listeners, setNodeRef, isDragging } = useDraggable({
    id: resource.id,
    data: { resource },
  });

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      className={cn(isDragging && "opacity-40")}
    >
      {children}
    </div>
  );
}

// --- Droppable folder target ---
function DroppableFolder({
  folderId,
  children,
}: {
  folderId: string;
  children: (isOver: boolean) => React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `drop-${folderId}`,
    data: { folderId },
  });

  return <div ref={setNodeRef}>{children(isOver)}</div>;
}

// --- Droppable breadcrumb ---
function DroppableBreadcrumb({
  folderId,
  children,
}: {
  folderId: string | null;
  children: (isOver: boolean) => React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `breadcrumb-${folderId ?? "root"}`,
    data: { folderId },
  });

  return <span ref={setNodeRef}>{children(isOver)}</span>;
}

function RootDropZone() {
  const { t } = useTranslation();
  const { setNodeRef, isOver } = useDroppable({
    id: "drop-root",
    data: { folderId: null },
  });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "my-2 flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-dashed px-4 text-body transition-colors duration-150 ease-out",
        isOver
          ? "border-control bg-surface-2 font-semibold text-foreground"
          : "border-control text-ink-2",
      )}
    >
      <FolderOpen className="h-4 w-4" />
      {t("resources.home")}
    </div>
  );
}

export function ResourceList({ slug, boardId, isFrozen = false }: ResourceListProps) {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const returnNavigation = useReturnNavigation();
  const { view, linkSearch, replaceSearch, openFolder, openFile, setFilter } = useResourceView();
  const scopeKey = `${slug}:${boardId ?? ""}`;
  const [selected, setSelected] = useState<{ scopeKey: string; resource: Resource } | null>(null);
  const selectedFile = selected?.scopeKey === scopeKey ? selected.resource : null;
  const { destination, close: closeDestination, retry: retryDestination } = useResourceDestination({
    slug, boardId, view, selectedFile, replaceSearch,
  });
  const [provisionalTrail, setProvisionalTrail] = useState<{ key: string; trail: Breadcrumb[] } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedResource, setSelectedResource] = useState<Resource | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [moveResource, setMoveResource] = useState<Resource | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Resource | null>(null);
  const [draggingResource, setDraggingResource] = useState<Resource | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    (localStorage.getItem("resource-view-mode") as ViewMode) ?? "list",
  );

  const currentParentId = view.folderId;
  // A text search spans the whole scope; type and tag filters stay in the folder.
  const isSearching = Boolean(view.query);
  const searchParams: ResourceSearchParams | undefined =
    view.query || view.resourceType || view.tag
      ? {
          q: view.query || undefined,
          resource_type: view.resourceType,
          tag: view.tag,
        }
      : undefined;

  const listQuery = useResources(slug, boardId, currentParentId, searchParams);
  const { data: resources, isLoading } = listQuery;
  const folderQuery = useResourceDetail(slug, boardId, isSearching ? null : currentParentId);
  const currentFolder = folderQuery.data?.id === currentParentId ? folderQuery.data : undefined;
  const folderUnavailable = currentParentId !== null && !isSearching && (
    folderQuery.isUnavailable ||
    (currentFolder !== undefined && currentFolder.resource_type !== "folder")
  );
  const folderTrail: Breadcrumb[] = !currentParentId || folderUnavailable
    ? []
    : currentFolder
      ? [...(currentFolder.ancestors ?? []), currentFolder].map(({ id, name }) => ({ id, name }))
      : provisionalTrail?.key === `${scopeKey}:${currentParentId}` ? provisionalTrail.trail : [];
  const breadcrumbs: Breadcrumb[] = [{ id: null, name: "home" }, ...folderTrail];
  const pathTruncated = currentFolder?.ancestors_complete === false;
  const listDenied = listQuery.isUnavailable;
  const listProblem =
    folderUnavailable || (listDenied && currentParentId !== null && !isSearching)
      ? "resources.folderUnavailable"
      : listDenied
        ? "resources.listUnavailable"
        : listQuery.error && !resources
          ? "resources.listLoadFailed"
          : null;
  const scopeDenied = isApiError(listQuery.error) &&
    (listQuery.error.status === 401 || listQuery.error.status === 403);

  useEffect(() => {
    if (selected && (destination.kind === "unavailable" || listDenied || folderUnavailable)) {
      setSelected(null);
    }
  }, [destination.kind, listDenied, folderUnavailable, selected]);

  useEffect(() => {
    // Selection can commit before the router transition. Clear on a committed
    // destination change, never against the old URL immediately after a click.
    setSelected((current) => current?.scopeKey === scopeKey && current.resource.id === view.resourceId
      ? current
      : null);
  }, [scopeKey, view.resourceId]);

  useEffect(() => {
    if (folderUnavailable || listDenied) setProvisionalTrail(null);
  }, [folderUnavailable, listDenied]);

  // The search box keeps its own typing draft. Back, or opening a matched
  // folder, changes q underneath it, so restart that draft from the URL.
  const typedQuery = useRef(view.query);
  const [toolbarGeneration, setToolbarGeneration] = useState(0);
  useEffect(() => {
    if (view.query === typedQuery.current) return;
    typedQuery.current = view.query;
    setToolbarGeneration((generation) => generation + 1);
  }, [view.query]);

  useEffect(() => {
    // Lost access drops this page's private return views along with the rows.
    if (scopeDenied) returnNavigation?.forget(location.pathname);
  }, [scopeDenied, returnNavigation, location.pathname]);

  const { data: availableTags } = useTags(slug, boardId);
  const deleteResource = useDeleteResource(slug, boardId);
  const downloadUrl = useDownloadUrl(slug, boardId);
  const updateResource = useUpdateResource(slug, boardId);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
  );
  // Drop targets are the folders on screen and the folders in the path above them.
  const dropFolderNames = new Map<string, string>();
  for (const crumb of folderTrail) if (crumb.id) dropFolderNames.set(crumb.id, crumb.name);
  for (const resource of resources ?? []) if (resource.resource_type === "folder") dropFolderNames.set(resource.id, resource.name);
  const dragAccessibility = resourceDragAccessibility(t, (folderId) =>
    folderId === null ? null : dropFolderNames.get(folderId) ?? null,
  );

  function handleViewModeChange(mode: ViewMode) {
    setViewMode(mode);
    localStorage.setItem("resource-view-mode", mode);
  }

  function openResourceEditor(resource: Resource) {
    setSelectedResource(resource);
    setEditorOpen(true);
  }

  function openMoveDialog(resource: Resource) {
    setMoveResource(resource);
    setMoveOpen(true);
  }

  async function handleDownload(resource: Resource) {
    try {
      const { download_url } = await downloadUrl.mutateAsync(resource.id);
      window.open(download_url, "_blank");
    } catch (error) {
      toast.error(t("resources.downloadFailed", { name: resource.name }), {
        description: resolveApiErrorMessage(error, t, i18n, { fallbackKey: "resources.requestFailed" }),
        action: { label: t("resources.retry"), onClick: () => void handleDownload(resource) },
      });
    }
  }

  function handleSearchChange(query: string) {
    typedQuery.current = query;
    setFilter("q", query || undefined);
  }

  function handleItemActivation(resource: Resource, event: React.MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (resource.resource_type === "folder") {
      // Rows of the previous folder or filter stay painted while the next list
      // loads; a folder followed from them would open a location the operator
      // is no longer looking at. A file is safe: it resolves by exact identity.
      if (listQuery.isPlaceholderData) {
        event.preventDefault();
        return;
      }
      const isChildOfCurrent = !isSearching && (resource.parent_id ?? null) === currentParentId;
      setProvisionalTrail({
        key: `${scopeKey}:${resource.id}`,
        trail: isChildOfCurrent ? [...folderTrail, { id: resource.id, name: resource.name }] : [],
      });
    } else {
      // The href is identity-only for new tabs and copying; selecting in
      // place keeps this view's folder and filters beneath the preview.
      event.preventDefault();
      setSelected({ scopeKey, resource });
      openFile(resource.id, event.currentTarget);
    }
  }

  function handlePreview(resource: Resource) {
    if (resource.resource_type !== "file") return;
    setSelected({ scopeKey, resource });
    openFile(resource.id, document.getElementById(resourceItemDomId(resource.id)));
  }

  function navigateToBreadcrumb(crumb: Breadcrumb) {
    if (crumb.id !== currentParentId) openFolder(crumb.id);
  }

  function handleDelete(resource: Resource) {
    setDeleteTarget(resource);
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    deleteResource.mutate(deleteTarget.id, {
      onSuccess: () => setDeleteTarget(null),
    });
  }

  function handleInlineRename(resourceId: string, newName: string) {
    updateResource.mutate({ resourceId, name: newName });
  }

  function handleDragStart(event: DragStartEvent) {
    setDraggingResource(event.active.data.current?.resource ?? null);
  }

  function handleDragEnd(event: DragEndEvent) {
    setDraggingResource(null);
    const { active, over } = event;
    if (!over) return;

    const draggedId = active.id as string;
    const dropData = over.data.current;
    const targetFolderId = dropData?.folderId ?? null;

    // Don't drop on self
    if (draggedId === targetFolderId) return;
    // Don't drop on current parent (no-op)
    const draggedResource = active.data.current?.resource as Resource | undefined;
    if (draggedResource?.parent_id === targetFolderId) return;

    updateResource.mutate({ resourceId: draggedId, parent_id: targetFolderId });
  }

  const sorted = resources
    ? [...resources].sort((a, b) => {
        if (a.resource_type !== b.resource_type) {
          return a.resource_type === "folder" ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      })
    : [];

  if (isLoading) {
    return (
      <SkeletonRegion label={t("resources.loadingList")} className="space-y-[var(--page-section-gap)]">
        <Skeleton className="h-[44px]" />
        <div className="border-y border-border">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="flex min-h-[44px] items-center gap-3 border-b border-border px-2 last:border-b-0">
              <Skeleton className="size-4" />
              <Skeleton className="h-4 w-[min(18rem,55%)]" />
              <Skeleton className="ml-auto h-3.5 w-20" />
            </div>
          ))}
        </div>
      </SkeletonRegion>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      accessibility={dragAccessibility}
    >
      <div className="space-y-[var(--page-section-gap)]">
        {/* Board tab: one slim line; workspace page keeps the full header. */}
        <PageHeader
          slim={Boolean(boardId)}
          title={t(boardId ? "resources.boardTitle" : "resources.workspaceTitle")}
          actions={
            <>
              <FrozenActionTooltip frozen={isFrozen}>
                <FileUploadButton
                  slug={slug}
                  boardId={boardId}
                  parentId={currentParentId}
                  disabled={isFrozen}
                />
              </FrozenActionTooltip>
              <FrozenActionTooltip frozen={isFrozen}>
                <Button onClick={() => setCreateOpen(true)} disabled={isFrozen}>
                  <Plus className="h-4 w-4" />
                  {t("resources.newFolder")}
                </Button>
              </FrozenActionTooltip>
            </>
          }
        />

        <div>
          <div className="pb-3">
            <ResourceToolbar
              key={toolbarGeneration}
              searchQuery={view.query}
              onSearchChange={handleSearchChange}
              resourceType={view.resourceType}
              onResourceTypeChange={(type) => setFilter("resource_type", type)}
              selectedTag={view.tag}
              onTagChange={(tag) => setFilter("tag", tag)}
              availableTags={availableTags ?? []}
              viewMode={viewMode}
              onViewModeChange={handleViewModeChange}
            />
          </div>

          {destination.kind === "loading" && (
            <SkeletonRegion label={t("resources.loadingDestination")} className="pb-2">
              <Skeleton className="h-4 w-[min(16rem,50%)]" />
            </SkeletonRegion>
          )}

          {/* Breadcrumbs (hidden while a text search spans the scope) */}
          {!isSearching && (
            <div className="pb-2">
              <nav aria-label={t("resources.folderPath")} className="flex flex-wrap items-center gap-1 text-body">
                {breadcrumbs.map((crumb, index) => (
                  <DroppableBreadcrumb
                    key={crumb.id ?? "root"}
                    folderId={crumb.id}
                  >
                    {(isOver) => (
                      <span className="flex items-center gap-1.5">
                        {index > 0 && (
                          <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
                        )}
                        {index === 1 && pathTruncated && (
                          <>
                            <span
                              title={t("resources.pathTruncated")}
                              className="flex items-center px-1 text-muted-foreground"
                            >
                              <MoreHorizontal aria-hidden className="h-4 w-4" />
                              <span className="sr-only">{t("resources.pathTruncated")}</span>
                            </span>
                            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => navigateToBreadcrumb(crumb)}
                          aria-current={index === breadcrumbs.length - 1 ? "location" : undefined}
                          className={cn(
                            "inline-flex min-h-[36px] items-center rounded-[var(--radius-cap)] px-1.5 transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-sm:min-h-[44px]",
                            index === breadcrumbs.length - 1
                              ? "font-semibold text-foreground"
                              : "text-ink-2 underline decoration-control decoration-1 underline-offset-4 hover:text-foreground hover:decoration-current",
                            isOver && "bg-surface-2 outline-2 -outline-offset-2 outline-control",
                          )}
                        >
                          {crumb.id === null ? t("resources.home") : crumb.name}
                        </button>
                      </span>
                    )}
                  </DroppableBreadcrumb>
                ))}
              </nav>
            </div>
          )}

          {/* Root drop zone — visible when dragging inside a subfolder */}
          {draggingResource && currentParentId !== null && (
            <RootDropZone />
          )}

          {/* Content */}
          {listProblem === "resources.listLoadFailed" ? (
            <EmptyState
              variant="error"
              title={t("resources.listLoadFailedTitle")}
              description={t(listProblem)}
              onRetry={() => void listQuery.refetch()}
              retrying={listQuery.isFetching}
            />
          ) : listProblem ? (
            // Lost access is not an error: a heading, why, and the way back to the top level.
            // It can arrive mid-session on a refresh, so it is spoken as a status.
            <div role="status">
              <EmptyState
                title={t(listProblem === "resources.folderUnavailable" ? "resources.folderUnavailableTitle" : "resources.listUnavailableTitle")}
                description={t(listProblem)}
                action={
                  currentParentId !== null ? (
                    <Button variant="outline" onClick={() => navigateToBreadcrumb({ id: null, name: "home" })}>
                      {t("resources.home")}
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) :!sorted.length && (isSearching || view.resourceType || view.tag) ? (
            <EmptyState title={t("resources.noMatchesTitle")} description={t("resources.noMatchesDescription")} />
          ) : !sorted.length ? (
            <EmptyState title={t("resources.empty")} description={t("resources.emptyDescription")} />
          ) : viewMode === "grid" ? (
            <ResourceGrid
              resources={sorted}
              linkSearch={linkSearch}
              onActivate={handleItemActivation}
              onPreview={handlePreview}
              onDownload={handleDownload}
              onRename={openResourceEditor}
              onMove={openMoveDialog}
              onDelete={handleDelete}
            />
          ) : (
            <ul role="list" aria-label={t("resources.title")} className="border-y border-border">
              {sorted.map((resource) => {
                const isFolder = resource.resource_type === "folder";
                const row = (isOverDrop: boolean) => (
                  <DraggableResourceRow resource={resource}>
                    <div
                      className={cn(
                        "group flex min-h-[44px] items-center gap-3 px-2 py-2 transition-colors duration-150 ease-out hover:bg-surface-1 has-[:focus-visible]:bg-surface-1",
                        isOverDrop && isFolder && "bg-surface-2 outline-2 -outline-offset-2 outline-control",
                      )}
                    >
                      <ContextLink
                        to={{ search: linkSearch(resource) }}
                        id={resourceItemDomId(resource.id)}
                        data-return-anchor
                        // Native link dragging would pre-empt the row's move drag.
                        draggable={false}
                        className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 rounded-[var(--radius-cap)] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        onClick={(event) => handleItemActivation(resource, event)}
                      >
                        {isFolder ? (
                          <FolderClosed aria-hidden="true" className="size-4 shrink-0 text-ink-2" />
                        ) : (
                          <FileText aria-hidden="true" className="size-4 shrink-0 text-ink-2" />
                        )}
                        {/* Block lines, not spans: the link's accessible name keeps a space between name and kind. */}
                        <div className="grid min-w-0 flex-1 gap-0.5">
                          <div className="truncate text-row font-semibold text-foreground">
                            <InlineEditName resource={resource} onRename={handleInlineRename} />
                          </div>
                          <div className="flex min-w-0 items-center gap-x-2 text-[13px] leading-5 text-ink-2">
                            <span className="truncate">
                              {resource.description || t(isFolder ? "resources.kindFolder" : "resources.kindFile")}
                            </span>
                            {resource.metadata?.tags?.length > 0 && (
                              <>
                                <span aria-hidden="true" className="text-muted-foreground">·</span>
                                <ResourceTagWords tags={resource.metadata.tags} limit={2} />
                              </>
                            )}
                          </div>
                        </div>
                      </ContextLink>

                      <span className="hidden w-20 shrink-0 text-right whitespace-nowrap md:block">
                        {resource.resource_type === "file" && resource.size_bytes != null ? (
                          <Figure className="text-figure text-ink-2">{formatByteFigure(resource.size_bytes)}</Figure>
                        ) : null}
                      </span>

                      <time
                        dateTime={resource.updated_at}
                        title={formatExactDateTime(resource.updated_at)}
                        className="hidden w-28 shrink-0 text-right text-small whitespace-nowrap text-ink-2 tabular-nums lg:block"
                      >
                        {formatWhen(resource.updated_at)}
                      </time>

                      <ResourceActionsMenu
                        resource={resource}
                        onPreview={handlePreview}
                        onDownload={handleDownload}
                        onRename={openResourceEditor}
                        onMove={openMoveDialog}
                        onDelete={handleDelete}
                      />
                    </div>
                  </DraggableResourceRow>
                );

                return (
                  <li key={resource.id} className="border-b border-border last:border-b-0">
                    {isFolder ? (
                      <DroppableFolder folderId={resource.id}>{(isOver) => row(isOver)}</DroppableFolder>
                    ) : (
                      row(false)
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Drag overlay */}
        <DragOverlay dropAnimation={null} modifiers={[snapToPointer]}>
          {draggingResource && (
            <div className="flex items-center gap-3 rounded-[var(--radius-sm)] border border-control bg-popover px-4 py-2 shadow-panel">
              {draggingResource.resource_type === "folder" ? (
                <FolderClosed className="h-4 w-4 text-ink-2" />
              ) : (
                <FileText className="h-4 w-4 text-ink-2" />
              )}
              <span className="font-display text-body font-semibold">{draggingResource.name}</span>
            </div>
          )}
        </DragOverlay>

        {/* Create folder dialog */}
        <CreateFolderDialog
          slug={slug}
          boardId={boardId}
          parentId={currentParentId}
          open={createOpen}
          onOpenChange={setCreateOpen}
        />

        {/* Resource editor sheet */}
        {selectedResource && (
          <ResourceEditor
            resource={selectedResource}
            slug={slug}
            boardId={boardId}
            open={editorOpen}
            onOpenChange={setEditorOpen}
          />
        )}

        {/* Move dialog */}
        <MoveDialog
          resource={moveResource}
          slug={slug}
          boardId={boardId}
          open={moveOpen}
          onOpenChange={setMoveOpen}
        />

        {/* Delete confirmation */}
        <ConfirmDialog
          open={deleteTarget !== null}
          onOpenChange={(open) => {
            if (!open) setDeleteTarget(null);
          }}
          title={t("resources.deleteTitle")}
          description={t("resources.deleteConfirm", {
            name: deleteTarget?.name ?? "",
          })}
          confirmLabel={t("common.delete")}
          cancelLabel={t("common.cancel")}
          pending={deleteResource.isPending}
          onConfirm={confirmDelete}
        />

        {/* Preview sheet: the URL's exact target, never a copied row */}
        <Sheet
          open={destination.kind === "file" || destination.kind === "unavailable" || destination.kind === "failed"}
          onOpenChange={(open) => {
            if (!open) {
              setSelected(null);
              closeDestination();
            }
          }}
        >
          <SheetContent className="flex flex-col gap-4 overflow-y-auto">
            {destination.kind === "file" ? (
              <PreviewContent
                // Identity-only key: refreshed metadata must not remount the
                // preview, re-sign its URL or refetch its body.
                key={`${slug}:${boardId ?? "workspace"}:${destination.resource.id}`}
                resource={destination.resource}
                locationUnavailable={!destination.locationVerified}
                slug={slug}
                boardId={boardId}
                onDownload={handleDownload}
              />
            ) : destination.kind === "unavailable" || destination.kind === "failed" ? (
              <DestinationProblem
                unavailable={destination.kind === "unavailable"}
                retrying={destination.retrying}
                onRetry={retryDestination}
              />
            ) : null}
          </SheetContent>
        </Sheet>
      </div>
    </DndContext>
  );
}

// --- Exact target that cannot be shown: no body, no download ---
function DestinationProblem({
  unavailable,
  retrying,
  onRetry,
}: {
  unavailable: boolean;
  retrying: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();

  return (
    <>
      <SheetHeader>
        <SheetTitle className="text-lg">{t("resources.unavailableTitle")}</SheetTitle>
      </SheetHeader>
      {/* The sheet's title is the h2; its state takes an h3. Lost access is not an error,
          but it can replace an open preview, so it is spoken as a status. */}
      {unavailable ? (
        <div role="status">
          <EmptyState
            headingLevel={3}
            className="py-2"
            title={t("resources.resourceUnavailableHeading")}
            description={t("resources.resourceUnavailable")}
            action={
              <Button variant="outline" disabled={retrying} onClick={onRetry}>
                {t("resources.retry")}
              </Button>
            }
          />
        </div>
      ) : (
        <EmptyState
          variant="error"
          headingLevel={3}
          className="py-2"
          title={t("resources.resourceLoadFailedTitle")}
          description={t("resources.resourceLoadFailed")}
          onRetry={onRetry}
          retrying={retrying}
        />
      )}
    </>
  );
}

// --- Preview content inside sheet ---
function PreviewContent({
  resource,
  locationUnavailable,
  slug,
  boardId,
  onDownload,
}: {
  resource: Resource;
  locationUnavailable: boolean;
  slug: string;
  boardId?: string;
  onDownload: (r: Resource) => void;
}) {
  const { t } = useTranslation();
  const { data: signedUrl, isError, isFetching, refetch } = usePreviewDownloadUrl(slug, boardId, resource);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  return (
    <>
      <SheetHeader>
        <SheetTitle className="text-lg">{resource.name}</SheetTitle>
        {resource.description && (
          <SheetDescription>{resource.description}</SheetDescription>
        )}
        {locationUnavailable && (
          <p className="text-xs text-muted-foreground">{t("resources.locationUnavailable")}</p>
        )}
      </SheetHeader>

      {/* Preview area */}
      <div className="flex-1 overflow-hidden rounded-[var(--radius-sm)] border border-border bg-surface-1">
        {isError || !resource.gcs_path ? (
          <EmptyState
            variant="error"
            headingLevel={3}
            className="p-4"
            title={t("resources.previewFailedTitle", { name: resource.name })}
            description={t(resource.gcs_path ? "resources.requestFailed" : "resources.fileUnavailable")}
            onRetry={resource.gcs_path ? () => void refetch() : undefined}
            retrying={isFetching}
          />
        ) : signedUrl ? (
          <LazyFilePreview
            resource={resource}
            downloadUrl={signedUrl}
            onRefreshUrl={async () => {
              if (!mounted.current) return undefined;
              const result = await refetch();
              // Cancelling an unmounted signing query can resolve with its old
              // URL. Do not let that continuation recreate the removed body query.
              return mounted.current && !result.isError ? result.data : undefined;
            }}
          />
        ) : (
          <SkeletonRegion label={t("resources.loadingPreview")} className="p-4">
            <Skeleton className="h-48 w-full" />
          </SkeletonRegion>
        )}
      </div>

      {/* Metadata */}
      <div className="space-y-3">
        {resource.metadata?.tags?.length > 0 && (
          <p className="text-[13px] leading-5 text-ink-2">
            <span className="sr-only">{t("resources.tags")}: </span>
            {resource.metadata.tags.join(" · ")}
          </p>
        )}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-body">
          <div>
            <dt className="text-[13px] text-ink-2">{t("resources.type")}</dt>
            <dd className="font-data text-[12.5px] break-all text-foreground">{resource.mime_type ?? resource.resource_type}</dd>
          </div>
          {resource.size_bytes != null && (
            <div>
              <dt className="text-[13px] text-ink-2">{t("resources.size")}</dt>
              <dd>
                <Figure className="text-figure text-foreground">{formatByteFigure(resource.size_bytes)}</Figure>
              </dd>
            </div>
          )}
        </dl>
      </div>

      {/* Actions */}
      <div className="flex gap-2 border-t border-border pt-4">
        <Button size="sm" variant="outline" onClick={() => onDownload(resource)}>
          <Download className="h-4 w-4" />
          {t("common.download")}
        </Button>
      </div>
    </>
  );
}

// Lazy-load FilePreview to avoid circular imports and keep bundle split clean
function LazyFilePreview({
  resource,
  downloadUrl,
  onRefreshUrl,
}: {
  resource: Resource;
  downloadUrl: string;
  onRefreshUrl: () => Promise<string | undefined>;
}) {
  const [Preview, setPreview] = useState<React.ComponentType<{
    resource: Resource;
    downloadUrl: string;
    onRefreshUrl?: () => Promise<string | undefined>;
  }> | null>(null);

  useEffect(() => {
    import("./preview/FilePreview").then((mod) => {
      setPreview(() => mod.FilePreview);
    });
  }, []);

  if (!Preview) return null;
  return <Preview resource={resource} downloadUrl={downloadUrl} onRefreshUrl={onRefreshUrl} />;
}
