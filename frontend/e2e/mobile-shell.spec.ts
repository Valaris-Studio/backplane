// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { test, expect } from "@playwright/test";
import en from "../src/i18n/locales/en.json" with { type: "json" };
import es from "../src/i18n/locales/es.json" with { type: "json" };
import pt from "../src/i18n/locales/pt-BR.json" with { type: "json" };

test.use({ storageState: process.env.BACKPLANE_E2E_STORAGE_STATE });

test("mobile shell preserves controls and confines board scrolling", async ({ page }) => {
  const slug = `mobile-gate-${Date.now()}`;
  expect((await page.request.post("/api/workspaces", { data: { name: slug, slug } })).status()).toBe(201);
  try {
    const response = await page.request.post(`/api/workspaces/${slug}/boards`, { data: { name: "Mobile board" } });
    expect(response.status()).toBe(201);
    const board = await response.json();
    const detail = await (await page.request.get(`/api/workspaces/${slug}/boards/${board.id}`)).json() as
      { columns: { name: string; position: number }[] };
    const columnNames = [...detail.columns].sort((a, b) => a.position - b.position).map((column) => column.name);
    expect(columnNames.length).toBeGreaterThan(1);

    for (const [language, labels] of [["en", en], ["es", es], ["pt-BR", pt]] as const) {
      await page.addInitScript((locale) => localStorage.setItem("i18n-lang", locale), language);
      // 640 CSS pixels also exercises reflow at the width of a 1280px window at 200% zoom.
      for (const width of [320, 390, 640]) {
        await page.setViewportSize({ width, height: 844 });
        for (const route of [`/${slug}/resources`, `/${slug}/boards/${board.id}/kanban`]) {
          await page.goto(route);
          await expect(page.getByRole("heading", { name: route.endsWith("/kanban") ? /^Mobile board/ : labels.resources.workspaceTitle })).toBeVisible();
          const account = page.getByRole("button", { name: labels.a11y.account.menu, exact: true });
          // Under 768px the compact top bar has no rail toggle: the bottom bar's "More" opens the full rail.
          const openRail = page.getByRole("navigation", { name: labels.shell.mobileNav.label })
            .getByRole("button", { name: labels.shell.mobileNav.more, exact: true });
          await expect(account).toBeVisible();
          await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
          for (const control of [account, openRail]) {
            const bounds = await control.boundingBox();
            expect(bounds).not.toBeNull();
            expect(bounds!.x).toBeGreaterThanOrEqual(0);
            expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
          }
          await page.locator("header summary").focus();
          await page.keyboard.press("Enter");
          const languageSelect = page.getByRole("combobox", { name: labels.a11y.languageSwitcher });
          await expect(languageSelect).toBeVisible();
          if (width === 320 && route.endsWith("/resources")) await page.screenshot({ path: test.info().outputPath(`${language}-controls.png`) });
          await languageSelect.selectOption(language);
          await page.keyboard.press("Escape");
          await expect(languageSelect).not.toBeVisible();
          await account.click();
          await expect(page.getByRole("menuitem").first()).toBeVisible();
          await page.keyboard.press("Escape");
          await openRail.click();
          await expect(page.getByRole("button", { name: labels.a11y.sidebar.closeMobile })).toBeVisible();
          // Tapping outside the drawer closes it.
          await page.mouse.click(width - 8, 100);
          await expect(page.getByRole("button", { name: labels.a11y.sidebar.closeMobile })).not.toBeVisible();
          // The drawer is a modal dialog: its own close button closes it, and so does Escape,
          // which hands focus back to "More".
          const drawer = page.getByRole("dialog", { name: labels.shell.drawer.label, exact: true });
          await openRail.click();
          await drawer.getByRole("button", { name: labels.a11y.sidebar.closeMobile, exact: true }).click();
          await expect(drawer).toBeHidden();
          await openRail.click();
          // The open drawer takes focus; only then is it the dialog Escape belongs to.
          await expect(drawer).toBeFocused();
          await page.keyboard.press("Escape");
          await expect(drawer).toBeHidden();
          await expect(openRail).toBeFocused();
          if (route.endsWith("/kanban")) {
            // Under 768px the board shows one column at a time; its column picker reaches
            // every other column, still without widening the document.
            const main = page.getByRole("main");
            const pickerName = (current: number) => labels.kanban.board.column.picker
              .replace("{{current}}", String(current)).replace("{{total}}", String(columnNames.length));
            const picker = main.getByRole("navigation", { name: pickerName(1), exact: true });
            const columnButton = (name: string) => picker.getByRole("button", { name: new RegExp(`^${name} \\d`) });
            for (const name of columnNames) await expect(columnButton(name)).toHaveCount(1);
            await expect(main.getByRole("region")).toHaveCount(1);
            const lastColumn = columnNames[columnNames.length - 1]!;
            await columnButton(lastColumn).click();
            await expect(main.getByRole("region", { name: lastColumn, exact: true })).toBeVisible();
            await expect(main.getByRole("navigation", { name: pickerName(columnNames.length), exact: true })).toBeVisible();
            await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
          }
          if (width === 320) await page.screenshot({ path: test.info().outputPath(`${language}-${route.endsWith("/kanban") ? "kanban" : "resources"}.png`) });
        }
      }
    }
  } finally {
    expect((await page.request.delete(`/api/workspaces/${slug}`)).status()).toBe(204);
  }
});
