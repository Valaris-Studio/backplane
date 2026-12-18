// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { useTranslation } from "react-i18next";
import { Loader2, Download, X } from "lucide-react";
import { getFileIcon } from "@/lib/file-icons";
import { formatByteFigure } from "@/lib/format";
import { isSafeMediaUrl, resolveMediaSrc } from "@/lib/media-src";

export function FileAttachmentView({ node, deleteNode, editor }: NodeViewProps) {
  const { t } = useTranslation();
  const { src, filename, fileSize, mimeType, uploading } = node.attrs;
  const FileIcon = getFileIcon(mimeType);
  const editable = editor.isEditable;

  if (uploading) {
    return (
      <NodeViewWrapper data-file-attachment="">
        <div className="group inline-flex max-w-sm items-center gap-2 rounded-[var(--radius-sm)] border border-control bg-surface-1 px-3 py-2">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
          <span className="truncate text-body text-muted-foreground">
            {t("editor.uploading")}
          </span>
        </div>
      </NodeViewWrapper>
    );
  }

  function handleClick() {
    if (isSafeMediaUrl(src)) window.open(resolveMediaSrc(src), "_blank", "noopener");
  }

  return (
    <NodeViewWrapper data-file-attachment="">
      <div className="group relative inline-flex max-w-sm items-center gap-2 rounded-[var(--radius-sm)] border border-control bg-surface-1 px-3 py-2 transition-colors hover:bg-accent">
        <FileIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
        <button
          type="button"
          onClick={handleClick}
          className="flex min-w-0 items-center gap-2 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="truncate text-body font-medium">{filename}</span>
          {fileSize > 0 && (
            <span className="shrink-0 font-data text-figure text-muted-foreground">
              {formatByteFigure(fileSize)}
            </span>
          )}
        </button>
        <Download aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-has-[:focus-visible]:opacity-100" />
        {editable && (
          <button
            type="button"
            onClick={deleteNode}
            aria-label={t("editableList.removeItem", { name: filename })}
            className="absolute -right-2 -top-2 flex size-[20px] items-center justify-center rounded-full bg-failure-fill text-failure-fill-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
            title={t("common.delete")}
          >
            <X aria-hidden="true" className="h-3 w-3" />
          </button>
        )}
      </div>
    </NodeViewWrapper>
  );
}
