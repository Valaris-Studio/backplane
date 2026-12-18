// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { Tooltip, TooltipContent } from "@/components/ui/tooltip";
import { useGoTo } from "./go-to-context";
import { goToAriaKeyshortcuts, goToShortcutHint } from "./use-go-to-hotkey";

// The field look (fill plus a control boundary) says "type here" before it is
// clicked. On the light rail the boundary reaches 3:1 only over the field
// fill, so the field carries its own background rather than the rail's.
const fieldLook =
  "rounded-sm bg-sidebar-field text-sidebar-foreground shadow-[inset_0_0_0_1px_var(--color-control)] transition-colors duration-150 ease-out hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring";

export function GoToTrigger({ collapsed = false }: { collapsed?: boolean }) {
  const { t } = useTranslation();
  const { openGoTo } = useGoTo();
  const label = t("shell.goto.trigger");
  const keyshortcuts = goToAriaKeyshortcuts();
  const shortcutKeys = goToShortcutHint();

  if (collapsed) {
    return (
      <Tooltip>
        <button
          type="button"
          onClick={(event) => openGoTo(event.currentTarget)}
          aria-label={label}
          aria-keyshortcuts={keyshortcuts}
          className={`${fieldLook} mx-auto mb-[10px] inline-flex size-[36px] items-center justify-center`}
        >
          <Search className="size-[16px]" aria-hidden />
        </button>
        <TooltipContent side="right">
          {label} <kbd className="ml-[4px] font-data">{shortcutKeys}</kbd>
        </TooltipContent>
      </Tooltip>
    );
  }

  return (
    <button
      type="button"
      onClick={(event) => openGoTo(event.currentTarget)}
      aria-keyshortcuts={keyshortcuts}
      className={`${fieldLook} mx-[4px] mb-[10px] flex h-[34px] items-center gap-[9px] pl-[10px] pr-[8px] text-left text-small max-md:h-[44px]`}
    >
      <Search className="size-[14px] shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <kbd aria-hidden className="shrink-0 rounded-sm px-[5px] font-data text-fine leading-[18px] shadow-[inset_0_0_0_1px_var(--color-control)]">
        {shortcutKeys}
      </kbd>
    </button>
  );
}
