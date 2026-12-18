// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Toaster } from "sonner";
import { useTheme } from "@/hooks/use-theme";

// Sonner's default-styled toasts read these custom properties for every toast
// type (richColors stays off — its hardcoded palette would bypass our tokens).
// Redefining them here, and per-type via classNames below, is the supported
// theming hook and avoids specificity fights with sonner's own stylesheet.
const toasterTokenVars = {
  "--normal-bg": "var(--color-popover)",
  "--normal-text": "var(--color-popover-foreground)",
  "--normal-border": "var(--color-control)",
  "--border-radius": "var(--radius-lg)",
} as CSSProperties;

export function ThemedToaster() {
  const { resolvedTheme } = useTheme();
  const { t } = useTranslation();

  // Beside the dialogs, which portal to <body>: inside #root, which isolates
  // its stacking, every toast sat under an open dialog's overlay, unreadable.
  return createPortal(
    <Toaster
      theme={resolvedTheme}
      position="bottom-right"
      closeButton
      // Sonner's own labels are English; the region names its hotkey itself.
      customAriaLabel={t("notifications.toastRegion")}
      style={toasterTokenVars}
      toastOptions={{
        // Sonner hardcodes its toast box-shadow in CSS with attribute-selector
        // specificity; inline style is the only reliable override.
        style: { boxShadow: "var(--shadow-panel)" },
        closeButtonAriaLabel: t("notifications.toastClose"),
        // A notice is a quiet line bounded at control contrast (comp
        // 09-estados). Success stays unlit; only failure takes its colour.
        classNames: {
          toast:
            "bg-popover text-popover-foreground border-control rounded-[var(--radius-lg)] text-body",
          description: "text-muted-foreground",
          error:
            "[--normal-bg:var(--color-failure-soft)] [--normal-text:var(--color-failure-soft-foreground)] [--normal-border:var(--color-failure)]",
        },
      }}
    />,
    document.body,
  );
}
