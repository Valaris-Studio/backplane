// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test } from "@playwright/test";
import en from "../src/i18n/locales/en.json" with { type: "json" };
import { cardA, cardHref, cardNames, installCardNavigationFixture } from "./fixtures/uxc-card-navigation-review";

test("a mention on a new line opens the picker and keeps the hard break on selection", async ({ page }) => {
  test.skip(process.env.BACKPLANE_E2E_UXC_CARD_NAVIGATION_FIXTURE !== "1", "Requires the synthetic card fixture");
  await installCardNavigationFixture(page);
  await page.goto(cardHref(cardA));
  // The card sheet is named by the card it shows.
  const editor = page.getByRole("dialog", { name: cardNames[cardA], exact: true }).locator('[contenteditable="true"]');
  await editor.fill("Write to a@syn");
  const picker = page.getByRole("listbox", { name: en.mentions.listLabel });
  await expect(picker).toBeHidden();

  await editor.press("End");
  await editor.press("Shift+Enter");
  await page.keyboard.type("@Syn");
  await expect(picker.getByRole("option", { name: /Synthetic operator/ })).toBeVisible();
  await editor.press("Enter");

  const paragraph = editor.locator("p");
  await expect(paragraph).toHaveCount(1);
  await expect(paragraph.locator("br")).toHaveCount(1);
  const mention = paragraph.locator("[data-mention-id]");
  await expect(mention).toHaveText("@Synthetic operator");
  await expect(paragraph).toHaveText("Write to a@syn@Synthetic operator ");
  await expect(picker).toBeHidden();
});
