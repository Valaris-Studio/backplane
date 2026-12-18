// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Checkbox } from "@/components/ui/checkbox";
import { Notice } from "@/features/auth/components/Notice";
import { cn } from "@/lib/utils";
import type { AccessibleWorkspace, WorkspaceAccess, WorkspaceAccessSelection } from "../workspace-access";

// Chooses, per workspace, whether an agent reaches it and which of its boards:
// some of them, or all of them including boards created later. Native inputs
// in reading order and no key handling of its own, so Tab and Space do it all;
// focus stays on whatever the person toggled. One workspace per row, on fine
// rules: a chosen row opens its board choices under its name.
export function WorkspaceAccessPicker({
  workspaces,
  value,
  onChange,
  disabled = false,
  allBoardsWarning,
  className,
}: {
  workspaces: readonly AccessibleWorkspace[];
  value: WorkspaceAccessSelection;
  onChange: (next: WorkspaceAccessSelection) => void;
  disabled?: boolean;
  allBoardsWarning?: string;
  className?: string;
}) {
  const changeAccess = (workspaceId: string, access: WorkspaceAccess | null) => {
    const next = new Map(value);
    if (access) next.set(workspaceId, access);
    else next.delete(workspaceId);
    onChange(next);
  };

  return (
    <div className={cn("border-t border-border", className)}>
      {workspaces.map((workspace) => (
        <WorkspaceChoice
          key={workspace.id}
          workspace={workspace}
          access={value.get(workspace.id)}
          disabled={disabled}
          allBoardsWarning={allBoardsWarning}
          onAccessChange={(access) => changeAccess(workspace.id, access)}
        />
      ))}
    </div>
  );
}

function WorkspaceChoice({
  workspace,
  access,
  disabled,
  allBoardsWarning,
  onAccessChange,
}: {
  workspace: AccessibleWorkspace;
  access: WorkspaceAccess | undefined;
  disabled: boolean;
  allBoardsWarning: string | undefined;
  onAccessChange: (access: WorkspaceAccess | null) => void;
}) {
  const { t } = useTranslation();
  const checkboxId = useId();
  const readOnlyId = useId();
  const choicesId = useId();
  const ticked = access !== undefined;

  const tickBoard = (boardId: string, boardTicked: boolean) => {
    if (!access) return;
    const boardIds = new Set(access.boardIds);
    if (boardTicked) boardIds.add(boardId);
    else boardIds.delete(boardId);
    onAccessChange({ allBoards: false, boardIds });
  };

  // Leaving All boards ticks every current board, so turning it off never
  // drops a board without the person seeing it go.
  const tickAllBoards = (allBoards: boolean) =>
    onAccessChange({
      allBoards,
      boardIds: allBoards ? new Set() : new Set(workspace.boards.map(({ id }) => id)),
    });

  return (
    <fieldset className="min-w-0 border-b border-border py-2">
      {/* Floated so the legend lays out as a row inside the fieldset rather than on its edge. */}
      <legend className="float-left w-full">
        <span className="flex min-h-[32px] flex-wrap items-center gap-x-2.5 gap-y-1">
          <input
            id={checkboxId}
            type="checkbox"
            checked={ticked}
            disabled={disabled}
            aria-controls={ticked ? choicesId : undefined}
            aria-describedby={workspace.canWrite ? undefined : readOnlyId}
            onChange={(event) =>
              onAccessChange(event.target.checked ? { allBoards: false, boardIds: new Set() } : null)
            }
            className="size-4 shrink-0 accent-primary disabled:cursor-not-allowed"
          />
          <label
            htmlFor={checkboxId}
            className={cn(
              "min-w-0 flex-1 cursor-pointer text-body wrap-anywhere",
              ticked ? "font-semibold" : "font-medium",
              disabled && "cursor-not-allowed opacity-60",
            )}
          >
            {workspace.name}
          </label>
          {workspace.canWrite ? null : (
            <span id={readOnlyId} className="text-small text-muted-foreground">
              {t("mcpConnect.readOnlyHere")}
            </span>
          )}
        </span>
      </legend>

      {access ? (
        <div id={choicesId} className="clear-left space-y-2.5 pt-1.5 pb-1 pl-[26px] [&_label]:text-body">
          <Checkbox
            checked={access.allBoards}
            onCheckedChange={tickAllBoards}
            disabled={disabled}
            label={<span className="wrap-anywhere">{t("mcpConnect.allBoards", { workspace: workspace.name })}</span>}
          />
          {access.allBoards ? (
            <>
              <p className="text-small text-ink-2 wrap-anywhere">
                {t("mcpConnect.allBoardsHelp", { workspace: workspace.name })}
              </p>
              <Notice kind="waiting" role="note">
                {allBoardsWarning ?? t("mcpConnect.allBoardsWarning")}
              </Notice>
            </>
          ) : workspace.boards.length === 0 ? (
            <p className="text-small text-muted-foreground">{t("mcpConnect.noBoards")}</p>
          ) : (
            workspace.boards.map((board) => (
              <Checkbox
                key={board.id}
                checked={access.boardIds.has(board.id)}
                onCheckedChange={(boardTicked) => tickBoard(board.id, boardTicked)}
                disabled={disabled}
                label={<span className="wrap-anywhere">{board.name}</span>}
              />
            ))
          )}
        </div>
      ) : null}
    </fieldset>
  );
}
