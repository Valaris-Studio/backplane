// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Active, Announcements, Over, ScreenReaderInstructions } from "@dnd-kit/core";
import type { TFunction } from "i18next";

interface DraggedResource {
  name: string;
}

/** A drop target's folder name; null for the top level, which reads as "Home". */
type FolderName = (folderId: string | null) => string | null;

function draggedName(active: Active): string {
  const resource = active.data.current?.resource as DraggedResource | undefined;
  return resource?.name ?? String(active.id);
}

function targetName(t: TFunction, over: Over, folderName: FolderName): string {
  const folderId = (over.data.current?.folderId ?? null) as string | null;
  return folderId === null ? t("resources.home") : (folderName(folderId) ?? t("resources.home"));
}

// The list drags with a pointer only (keyboard moves go through "Move to..."), so the
// instructions say that instead of dnd-kit's default "press the space bar".
export function resourceDragAccessibility(
  t: TFunction,
  folderName: FolderName,
): { screenReaderInstructions: ScreenReaderInstructions; announcements: Announcements } {
  return {
    screenReaderInstructions: { draggable: t("resources.drag.instructions", { moveTo: t("resources.moveTo") }) },
    announcements: {
      onDragStart: ({ active }) => t("resources.drag.pickedUp", { name: draggedName(active) }),
      onDragOver: ({ active, over }) =>
        over ? t("resources.drag.over", { name: draggedName(active), folder: targetName(t, over, folderName) }) : undefined,
      onDragEnd: ({ active, over }) =>
        over
          ? t("resources.drag.dropped", { name: draggedName(active), folder: targetName(t, over, folderName) })
          : t("resources.drag.droppedOutside", { name: draggedName(active) }),
      onDragCancel: ({ active }) => t("resources.drag.cancelled", { name: draggedName(active) }),
    },
  };
}
