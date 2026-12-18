// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test, type Locator } from "@playwright/test";
import en from "../src/i18n/locales/en.json" with { type: "json" };
import { installNavigationFixture, noteHref, originalNoteTitle } from "./fixtures/uxc-navigation-fixture";

async function textContrast(button: Locator) {
  return button.evaluate(async (element) => {
    await new Promise(requestAnimationFrame);
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    function paint(color: string) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
    }
    function luminance() {
      const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data, (byte) => {
        const channel = byte / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    }
    const surfaces = [];
    for (let node: Element | null = element; node; node = node.parentElement) {
      surfaces.push(getComputedStyle(node).backgroundColor);
    }
    paint("white");
    surfaces.reverse().forEach(paint);
    const background = luminance();
    paint(getComputedStyle(element).color);
    const ink = luminance();
    return (Math.max(ink, background) + 0.05) / (Math.min(ink, background) + 0.05);
  });
}

for (const scheme of ["light", "dark"] as const) {
  for (const mode of [scheme, "system"]) {
    test(`the discard label has sufficient contrast in ${scheme} mode (${mode} setting)`, async ({ page }, info) => {
      const opposite = scheme === "dark" ? "light" : "dark";
      await page.emulateMedia({ colorScheme: mode === "system" ? scheme : opposite, reducedMotion: "reduce" });
      await installNavigationFixture(page, "en", mode);
      await page.goto(noteHref);
      // A note opens for reading; its "Edit" turns the sheet into the editor.
      await page.getByRole("dialog", { name: `${en.notes.reading.sheetLabel} ${originalNoteTitle}`, exact: true })
        .getByRole("button", { name: en.notes.reading.edit, exact: true }).click();
      const editor = page.getByRole("dialog", { name: en.notes.editTitle });
      await editor.getByRole("textbox", { name: en.cards.titleLabel }).fill("Unsaved title");
      await page.keyboard.press("Escape");
      const discard = page.getByRole("alertdialog").getByRole("button", { name: en.unsavedChanges.discard });
      await expect(discard).toBeVisible();
      await expect(page.locator("html")).toHaveCSS("color-scheme", scheme);
      const normal = await textContrast(discard);
      await discard.hover();
      const hover = await textContrast(discard);
      await info.attach("contrast", { body: JSON.stringify({ normal, hover }), contentType: "application/json" });
      expect.soft(normal, "normal").toBeGreaterThanOrEqual(4.5);
      expect.soft(hover, "hover").toBeGreaterThanOrEqual(4.5);
    });
  }
}
