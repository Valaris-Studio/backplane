// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { StatusLabel, type LampKind } from "@/components/signal";
import { useTemplateDraftContext } from "../hooks/TemplateDraftProvider";

type SaveState = "conflict" | "saving" | "unsaved" | "saved";

// Autosave owns saving and unsaved, so neither waits on the person; only the
// latched conflict is a failure they must act on.
const SAVE_STATE_LAMP: Record<SaveState, LampKind> = {
  conflict: "failure",
  saving: "idle",
  unsaved: "idle",
  saved: "done",
};

/**
 * The autosave's only visible surface.
 *
 * The store has computed `dirty`/`saving`/`conflict` since it was written and
 * nothing ever rendered them, so an autosaving editor told the operator
 * nothing about whether their work was safe. Precedence is deliberate:
 * `conflict` is LATCHED (autosaving has stopped and only a reload moves
 * forward), so it must outrank a `saving` flag left over from the request that
 * lost the race.
 */
export function resolveSaveState(store: {
  conflict: boolean;
  saving: boolean;
  dirty: boolean;
}): SaveState {
  if (store.conflict) return "conflict";
  if (store.saving) return "saving";
  if (store.dirty) return "unsaved";
  return "saved";
}

export function TemplateSaveStatus() {
  const { t } = useTranslation();
  const store = useTemplateDraftContext();

  // A system template has no row to PATCH, so there is no save to report on.
  if (store.readOnly) return null;

  const state = resolveSaveState(store);

  return (
    <span className="inline-flex flex-wrap items-center gap-x-[10px] gap-y-[4px]">
      <span
        data-testid="loop-template-save-status"
        data-state={state}
        className="text-small"
      >
        <StatusLabel kind={SAVE_STATE_LAMP[state]}>
          {t(`loopTemplates.draft.status.${state}`)}
        </StatusLabel>
      </span>
      {state === "conflict" && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void store.reload()}
          data-testid="loop-template-save-status-reload"
        >
          {t("loopTemplates.draft.status.reload")}
        </Button>
      )}
    </span>
  );
}
