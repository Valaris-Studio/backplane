// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { MAIN_CONTENT_ID, focusPageMain } from "./main-content-id";

// The first stop of every shell, the workspace shell and the global bar alike.
export function SkipToContent() {
  const { t } = useTranslation();
  return (
    <a
      href={`#${MAIN_CONTENT_ID}`}
      onClick={(event) => {
        if (focusPageMain()) event.preventDefault();
      }}
      className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:left-[12px] focus-visible:top-[12px] focus-visible:z-50 focus-visible:rounded-sm focus-visible:bg-background focus-visible:px-[12px] focus-visible:py-[8px] focus-visible:text-body focus-visible:font-semibold focus-visible:text-foreground focus-visible:shadow-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {t("shell.skipToContent")}
    </a>
  );
}
