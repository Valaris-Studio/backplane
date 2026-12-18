// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { StatusLabel } from "@/components/signal";
import { formatWhen } from "@/lib/format";
import { FrozenActionTooltip } from "../FrozenActionTooltip";
import { SheetWhen } from "./SheetWhen";
import { sheetLink } from "./sheet-styles";

// "saved" is this person's own save in this sheet; "updated" is any other clean state, said as
// the card's last update because anyone's write (an agent, a move) moves that time.
type SaveState = "loading" | "saving" | "failed" | "unsaved" | "saved" | "updated";

interface Props {
  loaded: boolean;
  saving: boolean;
  dirty: boolean;
  saveErrorMessage: string | null;
  updatedAt: string;
  savedHere: boolean;
  saveLabel: string;
  saveDisabled: boolean;
  isFrozen: boolean;
  onSave: () => void;
  sessions: ReactNode;
  /** Under 640px the decision request rides in the foot so it stays within reach. */
  decisionRef?: Ref<HTMLDivElement>;
}

export function CardSheetFoot({
  loaded, saving, dirty, saveErrorMessage, updatedAt, savedHere, saveLabel, saveDisabled, isFrozen, onSave, sessions,
  decisionRef,
}: Props) {
  const { t } = useTranslation();
  const state: SaveState = !loaded ? "loading"
    : saving ? "saving"
      : saveErrorMessage !== null ? "failed"
        : dirty ? "unsaved"
          : savedHere ? "saved"
            : "updated";
  return (
    // A div, not a <footer>: inside the portalled dialog a <footer> becomes a page contentinfo.
    <div className="grid shrink-0 grid-cols-2 items-center gap-x-[10px] gap-y-[8px] border-t border-border px-[16px] pb-[14px] pt-[12px] sm:flex sm:gap-[18px] sm:pl-[30px] sm:pr-[28px]">
      <div data-save-state={state} className="col-span-2 flex min-w-0 flex-wrap items-center gap-x-[14px] gap-y-[4px] text-body sm:text-small">
        {state === "failed" ? (
          <>
            <p role="alert" className="min-w-0">
              <StatusLabel kind="failure">{saveErrorMessage}</StatusLabel>
            </p>
            <button type="button" className={sheetLink} disabled={saveDisabled} onClick={onSave}>
              {t("cards.sheet.saveAgain")}
            </button>
          </>
        ) : (
          <>
            {/* The live region carries the save state only. The last-update time ticks every
                half minute, so inside it a screen reader would hear it again and again. */}
            <span role="status" className="min-w-0 empty:hidden">
              {state === "loading" && <StatusLabel kind="idle">{t("common.loading")}</StatusLabel>}
              {state === "saving" && <StatusLabel kind="live">{t("common.saving")}</StatusLabel>}
              {state === "unsaved" && <StatusLabel kind="waiting">{t("cards.sheet.unsaved")}</StatusLabel>}
              {state === "saved" && <StatusLabel kind="done">{t("cards.sheet.saved")}</StatusLabel>}
            </span>
            {state === "updated" && <UpdatedAt at={updatedAt} />}
          </>
        )}
        {sessions}
      </div>
      {decisionRef ? (
        <div ref={decisionRef} className="flex min-w-0 flex-wrap items-center gap-[8px] text-[15px] [&>:is(button,a)]:h-[48px] [&>:is(button,a)]:w-full [&>:is(button,a)]:whitespace-normal" />
      ) : null}
      <div className={decisionRef ? "min-w-0" : "col-span-2 sm:ml-auto"}>
        <FrozenActionTooltip frozen={isFrozen} className="block">
          <Button onClick={onSave} disabled={saveDisabled} className="max-sm:h-[48px] max-sm:w-full max-sm:text-[15px]">
            {saveLabel}
          </Button>
        </FrozenActionTooltip>
      </div>
    </div>
  );
}

// "Updated 2 min ago" goes stale on screen; a half-minute tick keeps it true without re-rendering the sheet.
function UpdatedAt({ at }: { at: string }) {
  const { t } = useTranslation();
  const [, setTick] = useState(0);
  useEffect(() => {
    const interval = window.setInterval(() => setTick((tick) => tick + 1), 30_000);
    return () => window.clearInterval(interval);
  }, []);
  if (!formatWhen(at)) return null;
  return (
    <StatusLabel kind="done">
      <SheetWhen at={at} phrase={(when) => t("cards.sheet.updated", { when })} />
    </StatusLabel>
  );
}
