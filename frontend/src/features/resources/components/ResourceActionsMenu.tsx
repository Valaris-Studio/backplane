// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Download, FileText, MoreHorizontal, Move, Pencil, Trash2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { Resource } from "@/types/resource";

export interface ResourceActions {
  onPreview: (resource: Resource) => void;
  onDownload: (resource: Resource) => void;
  onRename: (resource: Resource) => void;
  onMove: (resource: Resource) => void;
  onDelete: (resource: Resource) => void;
}

// Quiet until the row is hovered on a pointer screen, but always there for touch,
// for keyboard focus and while its menu is open.
export function ResourceActionsMenu({
  resource,
  className,
  onPreview,
  onDownload,
  onRename,
  onMove,
  onDelete,
}: ResourceActions & { resource: Resource; className?: string }) {
  const { t } = useTranslation();
  const isFile = resource.resource_type === "file";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("resources.actionsFor", { name: resource.name })}
        className={cn(
          "flex size-[44px] shrink-0 items-center justify-center rounded-[var(--radius-cap)] text-ink-2 hover:bg-accent hover:text-accent-foreground sm:size-[36px] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 sm:aria-expanded:opacity-100",
          className,
        )}
      >
        <MoreHorizontal aria-hidden="true" className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {isFile && (
          <DropdownMenuItem onClick={() => onPreview(resource)}>
            <FileText className="h-4 w-4" />
            {t("resources.preview")}
          </DropdownMenuItem>
        )}
        {isFile && (
          <DropdownMenuItem onClick={() => onDownload(resource)}>
            <Download className="h-4 w-4" />
            {t("common.download")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => onRename(resource)}>
          <Pencil className="h-4 w-4" />
          {t("common.rename")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onMove(resource)}>
          <Move className="h-4 w-4" />
          {t("resources.moveTo")}
        </DropdownMenuItem>
        <DropdownMenuItem className="text-failure" onClick={() => onDelete(resource)}>
          <Trash2 className="h-4 w-4" />
          {t("common.delete")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ResourceTagWords({ tags, limit, className }: { tags: string[] | undefined; limit: number; className?: string }) {
  if (!tags?.length) return null;
  const shown = tags.slice(0, limit);
  const hidden = tags.length - shown.length;
  return (
    <span className={cn("truncate text-[13px] text-ink-2", className)}>
      {shown.join(" · ")}
      {hidden > 0 ? <span className="font-data text-[12px]">{` +${hidden}`}</span> : null}
    </span>
  );
}
