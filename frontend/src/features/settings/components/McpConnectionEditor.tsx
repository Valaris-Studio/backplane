// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { isApiError } from "@/lib/api-error";
import { WorkspaceAccessPicker } from "@/features/mcp-connect/components/WorkspaceAccessPicker";
import {
  BOARDS_READ,
  CARDS_WRITE,
  DECISIONS_REQUEST,
  NOTES_WRITE,
  OFFLINE_ACCESS,
  RESOLUTION_READ,
} from "@/features/mcp-connect/scopes";
import {
  accessibleWorkspace,
  chosenWorkspaces,
  joinNames,
  refusedWriteScope,
  selectionFromConnection,
  selectionGap,
  workspaceChoices,
  type WorkspaceAccessSelection,
} from "@/features/mcp-connect/workspace-access";
import type { McpConnection } from "@/types/mcp-connection";
import {
  connectionWorkspaces,
  useMcpConnectionChoices,
  useUpdateMcpConnection,
} from "../api/use-mcp-connections";

const UPDATE_ERRORS: Record<string, string> = {
  mcp_selection_not_allowed: "settings.mcpConnections.errors.selectionNotAllowed",
  mcp_selection_required: "settings.mcpConnections.errors.selectionRequired",
  // Both mean the server expected another shape of change than this page sent.
  mcp_selection_ambiguous: "settings.mcpConnections.errors.editorOutdated",
  mcp_connection_editor_outdated: "settings.mcpConnections.errors.editorOutdated",
  mcp_connection_revoked: "settings.mcpConnections.errors.revoked",
};

const ROLE_REFUSALS = {
  [NOTES_WRITE]: "settings.mcpConnections.errors.notesNotAllowed",
  [CARDS_WRITE]: "settings.mcpConnections.errors.cardsNotAllowed",
} as const;

function updateErrorMessageKey(error: unknown, sentScopes: readonly string[]): string {
  if (isApiError(error)) {
    if (error.errorCode === "mcp_scope_not_allowed_for_role") {
      return ROLE_REFUSALS[refusedWriteScope(error, sentScopes)];
    }
    const known = UPDATE_ERRORS[error.errorCode ?? ""];
    if (known) return known;
    if (error.status === 404) return "settings.mcpConnections.errors.notFound";
    if (error.status === 429) return "settings.mcpConnections.errors.rateLimited";
  }
  return "settings.mcpConnections.errors.saveFailed";
}

// Widens or narrows a connection from Backplane, without going back to the
// agent. Only what the connection already has starts ticked.
export function McpConnectionEditor({
  connection,
  agentName,
  onSaved,
  onCancel,
}: {
  connection: McpConnection;
  agentName: string;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const { t, i18n } = useTranslation();
  const saveHintId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const choices = useMcpConnectionChoices();
  const update = useUpdateMcpConnection();
  const workspaces = useMemo(() => (choices.data ?? []).map(accessibleWorkspace), [choices.data]);
  const [selection, setSelection] = useState<WorkspaceAccessSelection>(() =>
    selectionFromConnection(connectionWorkspaces(connection)),
  );
  // A write the person sees as off must not come back on when they add a
  // workspace where their role allows it.
  const heldWritesUsable = connectionWorkspaces(connection).some(({ can_write }) => can_write);
  const [leavesNotes, setLeavesNotes] = useState(() => heldWritesUsable && connection.scopes.includes(NOTES_WRITE));
  const [changesCards, setChangesCards] = useState(
    () => heldWritesUsable && connection.scopes.includes(CARDS_WRITE),
  );
  const [readsResolution, setReadsResolution] = useState(() => connection.scopes.includes(RESOLUTION_READ));
  const [requestsDecisions, setRequestsDecisions] = useState(() => connection.scopes.includes(DECISIONS_REQUEST));

  // The Edit button that opened this form is gone, so focus starts here.
  useEffect(() => formRef.current?.focus(), []);

  const chosen = chosenWorkspaces(workspaces, selection);
  const writableSomewhere = chosen.some(({ canWrite }) => canWrite);
  const readOnlyNames = chosen.filter(({ canWrite }) => !canWrite).map(({ name }) => name);
  const gap = choices.isSuccess ? selectionGap(workspaces, selection) : null;
  // A write held where no chosen workspace can use it is shown, and sent, as off.
  const notesChosen = leavesNotes && writableSomewhere;
  const cardsChosen = changesCards && writableSomewhere;
  const scopes = [
    BOARDS_READ,
    ...(notesChosen ? [NOTES_WRITE] : []),
    ...(cardsChosen ? [CARDS_WRITE] : []),
    ...(readsResolution ? [RESOLUTION_READ] : []),
    ...(requestsDecisions ? [DECISIONS_REQUEST] : []),
  ];
  const busy = update.isPending;

  const changeSelection = (next: WorkspaceAccessSelection) => {
    setSelection(next);
    if (!chosenWorkspaces(workspaces, next).some(({ canWrite }) => canWrite)) {
      setLeavesNotes(false);
      setChangesCards(false);
    }
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !choices.isSuccess || gap !== null) return;
    update.mutate(
      {
        connectionId: connection.id,
        change: {
          workspaces: workspaceChoices(workspaces, selection, connection.workspace.id),
          scopes,
        },
      },
      { onSuccess: onSaved },
    );
  };

  const writeHint = (notAllowedKey: string, pausedKey: string, ticked: boolean): string | undefined => {
    if (chosen.length === 0) return t("settings.mcpConnections.chooseAWorkspace");
    if (!writableSomewhere) return t(notAllowedKey);
    if (ticked && readOnlyNames.length > 0) {
      return t(pausedKey, { workspaces: joinNames(readOnlyNames, i18n.resolvedLanguage) });
    }
    return undefined;
  };

  let saveHint: string | null = null;
  if (gap?.kind === "noWorkspace") saveHint = t("settings.mcpConnections.chooseAWorkspace");
  else if (gap?.kind === "noBoards") {
    saveHint = t("settings.mcpConnections.chooseBoardsIn", { workspace: gap.workspace.name });
  }

  return (
    <form
      ref={formRef}
      tabIndex={-1}
      onSubmit={save}
      noValidate
      aria-label={t("a11y.settings.mcpConnections.edit", { agent: agentName })}
      className="space-y-4 rounded-[var(--radius-md)] border border-border/60 p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-semibold">{t("settings.mcpConnections.workspaces")}</legend>
        {choices.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t("settings.mcpConnections.loadingChoices")}
          </p>
        ) : choices.isError ? (
          <div role="alert" className="space-y-2 text-sm text-destructive">
            <p>{t("settings.mcpConnections.choicesLoadFailed")}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={choices.isFetching}
              onClick={() => void choices.refetch()}
            >
              {t("settings.mcpConnections.tryAgain")}
            </Button>
          </div>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">{t("settings.mcpConnections.chooseWorkspaces")}</p>
            <WorkspaceAccessPicker
              workspaces={workspaces}
              value={selection}
              onChange={changeSelection}
              disabled={busy}
              allBoardsWarning={t("settings.mcpConnections.allBoardsWarning")}
            />
          </>
        )}
      </fieldset>

      {choices.isSuccess ? (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-semibold">{t("settings.mcpConnections.permissions")}</legend>
          <ul className="space-y-1 text-sm">
            <li>{t("settings.mcpConnections.readBoards")}</li>
            {connection.scopes.includes(OFFLINE_ACCESS) ? (
              <li>{t("settings.mcpConnections.staysConnected")}</li>
            ) : null}
          </ul>
          {/* A read, so no workspace role ever disables or pauses it. */}
          <Checkbox
            checked={readsResolution}
            onCheckedChange={setReadsResolution}
            disabled={busy}
            label={t("settings.mcpConnections.readResolution")}
          />
          {/* Any role may hold it: where the role cannot change anything, it only reads. */}
          <Checkbox
            checked={requestsDecisions}
            onCheckedChange={setRequestsDecisions}
            disabled={busy}
            label={t("settings.mcpConnections.requestDecisions")}
            description={
              <>
                <span className="block">{t("settings.mcpConnections.requestDecisionsDetail")}</span>
                {requestsDecisions && readOnlyNames.length > 0 ? (
                  <>
                    {" "}
                    <span className="block">
                      {t("settings.mcpConnections.decisionsPaused", {
                        workspaces: joinNames(readOnlyNames, i18n.resolvedLanguage),
                      })}
                    </span>
                  </>
                ) : null}
              </>
            }
          />
          <Checkbox
            checked={notesChosen}
            onCheckedChange={setLeavesNotes}
            disabled={busy || !writableSomewhere}
            label={t("settings.mcpConnections.leaveNotes")}
            description={writeHint(
              "settings.mcpConnections.notesNotAllowed",
              "settings.mcpConnections.notesPaused",
              notesChosen,
            )}
          />
          <Checkbox
            checked={cardsChosen}
            onCheckedChange={setChangesCards}
            disabled={busy || !writableSomewhere}
            label={t("settings.mcpConnections.changeCards")}
            description={writeHint(
              "settings.mcpConnections.cardsNotAllowed",
              "settings.mcpConnections.cardsPaused",
              cardsChosen,
            )}
          />
        </fieldset>
      ) : null}

      {update.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t(updateErrorMessageKey(update.error, scopes))}
        </p>
      ) : null}

      {saveHint !== null ? (
        <p id={saveHintId} className="text-xs text-muted-foreground wrap-anywhere">
          {saveHint}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={busy || !choices.isSuccess || gap !== null}
          aria-describedby={saveHint !== null ? saveHintId : undefined}
        >
          {t("settings.mcpConnections.save")}
        </Button>
      </div>
    </form>
  );
}
