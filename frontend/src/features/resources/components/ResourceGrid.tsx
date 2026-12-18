// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { FileText, FolderClosed } from "lucide-react";
import { ContextLink } from "@/components/shared/ContextLink";
import { Figure } from "@/components/signal";
import { formatByteFigure } from "@/lib/format";
import { ResourceActionsMenu, ResourceTagWords } from "./ResourceActionsMenu";
import { cn } from "@/lib/utils";
import { resourceItemDomId } from "../hooks/use-resource-destination";
import type { Resource } from "@/types/resource";

// Pointer listeners only, as in the list: without a keyboard drag sensor, dnd-kit's
// attributes would make the entry a role="button" tab stop around its link and actions.
function DraggableGridCard({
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

function DroppableGridFolder({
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

interface ResourceGridProps {
  resources: Resource[];
  linkSearch: (resource: Resource) => string;
  onActivate: (resource: Resource, event: React.MouseEvent<HTMLAnchorElement>) => void;
  onPreview: (resource: Resource) => void;
  onDownload: (resource: Resource) => void;
  onRename: (resource: Resource) => void;
  onMove: (resource: Resource) => void;
  onDelete: (resource: Resource) => void;
}

export function ResourceGrid({
  resources,
  linkSearch,
  onActivate,
  onPreview,
  onDownload,
  onRename,
  onMove,
  onDelete,
}: ResourceGridProps) {
  const { t } = useTranslation();

  return (
    <ul role="list" aria-label={t("resources.title")} className="grid grid-cols-2 gap-x-6 sm:grid-cols-3 lg:grid-cols-4">
      {resources.map((resource) => {
        const isFolder = resource.resource_type === "folder";

        const card = (isOverDrop: boolean) => (
          <DraggableGridCard resource={resource}>
            <div
              className={cn(
                "group relative flex items-start gap-1 border-t border-border transition-colors duration-150 ease-out hover:bg-surface-1 has-[:focus-visible]:bg-surface-1",
                isOverDrop && isFolder && "bg-surface-2 outline-2 -outline-offset-2 outline-control",
              )}
            >
              <ContextLink
                to={{ search: linkSearch(resource) }}
                id={resourceItemDomId(resource.id)}
                data-return-anchor
                // Native link dragging would pre-empt the card's move drag.
                draggable={false}
                className="grid min-h-[96px] min-w-0 flex-1 content-start gap-1.5 rounded-[var(--radius-cap)] px-2 pt-3 pb-4 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                onClick={(event) => onActivate(resource, event)}
              >
                {isFolder ? (
                  <FolderClosed aria-hidden="true" className="size-5 text-ink-2" />
                ) : (
                  <FileText aria-hidden="true" className="size-5 text-ink-2" />
                )}
                <span className="line-clamp-2 text-row font-semibold break-words text-foreground">
                  {resource.name}
                </span>
                {isFolder || resource.size_bytes == null ? (
                  <span className="text-small text-ink-2">
                    {t(isFolder ? "resources.kindFolder" : "resources.kindFile")}
                  </span>
                ) : (
                  <Figure className="text-figure text-ink-2">{formatByteFigure(resource.size_bytes)}</Figure>
                )}
                <ResourceTagWords tags={resource.metadata?.tags} limit={3} />
              </ContextLink>
              <ResourceActionsMenu
                resource={resource}
                className="mt-1.5"
                onPreview={onPreview}
                onDownload={onDownload}
                onRename={onRename}
                onMove={onMove}
                onDelete={onDelete}
              />
            </div>
          </DraggableGridCard>
        );

        return (
          <li key={resource.id} className="min-w-0">
            {isFolder ? (
              <DroppableGridFolder folderId={resource.id}>{(isOver) => card(isOver)}</DroppableGridFolder>
            ) : (
              card(false)
            )}
          </li>
        );
      })}
    </ul>
  );
}
