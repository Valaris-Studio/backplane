// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test, type Locator } from "@playwright/test";
import en from "../src/i18n/locales/en.json" with { type: "json" };
import { installPublicationFixture, publicationNotes, publicationRoute } from "./fixtures/uxc-publication-fixture";

test.use({ reducedMotion: "reduce", serviceWorkers: "block" });

async function measure(sheet: Locator) {
  return sheet.getByRole("article").evaluate(article => {
    const grid = article.parentElement!;
    const margin = grid.querySelector("aside")!;
    const text = article.querySelector(".tiptap p")!;
    return {
      sheet: article.closest('[role="dialog"]')!.clientWidth,
      paper: article.clientWidth,
      paragraph: text.clientWidth,
      line: text.parentElement!.clientWidth,
      beside: margin.getBoundingClientRect().left >= article.getBoundingClientRect().right,
      overflow: Math.max(...[grid, article, document.documentElement].map(box => box.scrollWidth - box.clientWidth)),
    };
  });
}

for (const width of [1640, 390]) {
  test(`a board note fills the resizable sheet in reading and editing at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await installPublicationFixture(page, "en");
    // Unbroken hashes and code must not set the minimum width of the whole sheet.
    const unbrokenText = "longword".repeat(28);
    const content = JSON.stringify({ type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: publicationNotes.ui.title }] },
      { type: "paragraph", content: [{ type: "text", text: unbrokenText }] },
      { type: "codeBlock", content: [{ type: "text", text: unbrokenText }] },
    ] });
    await page.route(url => url.pathname === `/api/workspaces${publicationRoute}/${publicationNotes.ui.id}`, route => {
      if (route.request().method() !== "GET") return route.fallback();
      return route.fulfill({ json: { ...publicationNotes.ui, content } });
    });
    await page.goto(publicationRoute);
    await page.getByRole("link", { name: publicationNotes.ui.title, exact: true }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByText(en.notes.reading.boardNote, { exact: true })).toBeVisible();
    for (const editing of [false, true]) {
      if (editing) await sheet.getByRole("button", { name: en.notes.reading.edit, exact: true }).click();
      await expect(sheet.locator(`.tiptap[contenteditable=${editing}]`)).toContainText(publicationNotes.ui.title);
      await expect(sheet.locator(".tiptap pre")).toContainText(unbrokenText);
      const before = await measure(sheet);
      expect.soft(before.overflow).toBeLessThanOrEqual(1);
      expect(before.beside).toBe(width === 1640);
      const handle = sheet.getByRole("separator");
      if (width === 390) {
        await expect(handle).toHaveCount(0);
        continue;
      }
      for (let i = 0; i < 12; i++) await handle.press("ArrowLeft");
      const after = await measure(sheet);
      expect(after.sheet).toBeGreaterThan(before.sheet + 300);
      expect.soft(after.paper).toBeGreaterThan(before.paper + 200);
      expect.soft(after.paragraph).toBeGreaterThan(before.paragraph + 200);
      expect.soft(after.paragraph).toBeGreaterThanOrEqual(after.line - 1);
      expect.soft(after.overflow).toBeLessThanOrEqual(1);
      await handle.press("Home");
    }
    expect(fixture.unexpected).toEqual([]);
  });
}
