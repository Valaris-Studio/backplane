// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { toast } from "sonner";
import { act, renderWithProviders, screen } from "@/test/test-utils";
import { ThemedToaster } from "@/components/ThemedToaster";
import i18n from "@/i18n/config";

describe("ThemedToaster", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("passes the resolved dark theme through to sonner", async () => {
    localStorage.setItem("valaris-theme", "dark");
    renderWithProviders(<ThemedToaster />);

    act(() => {
      toast("dark mode toast");
    });
    await screen.findByText("dark mode toast");

    const toaster = document.querySelector("[data-sonner-toaster]");
    expect(toaster).not.toBeNull();
    // sonner v2 exposes the resolved theme as data-sonner-theme
    expect(toaster?.getAttribute("data-sonner-theme")).toBe("dark");
  });

  it("styles toasts with popover tokens and renders a close button", async () => {
    localStorage.setItem("valaris-theme", "light");
    renderWithProviders(<ThemedToaster />);

    act(() => {
      toast("token styled toast");
    });
    await screen.findByText("token styled toast");

    // Surface tokens flow through sonner's --normal-* CSS-variable hooks set
    // on the toaster element (the supported theming path for styled toasts).
    const toaster = document.querySelector(
      "[data-sonner-toaster]",
    ) as HTMLElement;
    expect(toaster.style.getPropertyValue("--normal-bg")).toBe(
      "var(--color-popover)",
    );
    expect(toaster.style.getPropertyValue("--normal-text")).toBe(
      "var(--color-popover-foreground)",
    );
    // The notice is bounded at control contrast, like the comps' aviso.
    expect(toaster.style.getPropertyValue("--normal-border")).toBe(
      "var(--color-control)",
    );
    expect(toaster.style.getPropertyValue("--border-radius")).toBe(
      "var(--radius-lg)",
    );

    const toastEl = document.querySelector(
      "[data-sonner-toast]",
    ) as HTMLElement;
    expect(toastEl.style.boxShadow).toBe("var(--shadow-panel)");
    expect(toastEl.querySelector("[data-close-button]")).not.toBeNull();
  });

  it("keeps success quiet and gives failure its soft fill, via tokens not sonner richColors", async () => {
    renderWithProviders(<ThemedToaster />);

    act(() => {
      toast.success("all good");
      toast.error("it broke");
    });
    await screen.findByText("all good");
    await screen.findByText("it broke");

    const successEl = document.querySelector('[data-sonner-toast][data-type="success"]');
    const errorEl = document.querySelector('[data-sonner-toast][data-type="error"]');
    // Normal state is unlit: a success notice is the plain notice.
    expect(successEl?.className ?? "").not.toContain("--normal-bg");
    expect(errorEl?.className).toContain("var(--color-failure-soft)");
    expect(errorEl?.className).toContain("var(--color-failure-soft-foreground)");
    // richColors would swap in sonner's hardcoded palette, bypassing tokens.
    expect(successEl?.getAttribute("data-rich-colors")).not.toBe("true");
  });

  describe("labels in the reader's language (F23)", () => {
    afterEach(async () => {
      await i18n.changeLanguage("en");
    });

    it("names the notices region and each close button in the current language", async () => {
      await i18n.changeLanguage("es");
      renderWithProviders(<ThemedToaster />);
      act(() => {
        toast("Tablero archivado");
      });
      await screen.findByText("Tablero archivado");

      expect(document.querySelector("section[aria-live]")).toHaveAttribute("aria-label", "Avisos (Alt+T)");
      // Sonner keeps earlier tests' toasts in its store, so every close button counts.
      expect(screen.getAllByRole("button", { name: "Cerrar aviso" }).length).toBeGreaterThan(0);
      expect(screen.queryByRole("button", { name: "Close toast" })).toBeNull();
    });
  });
});
