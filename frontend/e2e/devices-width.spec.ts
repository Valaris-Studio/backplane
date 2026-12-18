// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test } from "@playwright/test";
import es from "../src/i18n/locales/es.json" with { type: "json" };
import { installWindowFixture, slug } from "./fixtures/session-window-fixture";

test.use({
  storageState: { cookies: [], origins: [] },
  reducedMotion: "reduce",
  serviceWorkers: "block",
  viewport: { width: 390, height: 844 },
});

test("the device capture levels table scrolls without widening the phone layout", async ({ page, baseURL }) => {
  test.skip(!baseURL || !["127.0.0.1", "localhost", "[::1]"].includes(new URL(baseURL).hostname), "The synthetic session fixture requires loopback.");
  const fixture = await installWindowFixture(page, "es", "dark");
  await page.route("**/api/me/companion/installations", (route) => route.fulfill({ json: [] }));
  await page.addInitScript(() => localStorage.setItem("valaris:companionAnnouncement:seen", "1"));
  await page.goto(`/${slug}/sessions/devices`);
  const levels = page.getByRole("table", { name: es.sessions.devices.levels.title });
  await expect(levels).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const table = await levels.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
      return {
        right: element.getBoundingClientRect().right,
        lastColumn: element.querySelector("thead th:last-child")!.getBoundingClientRect().right,
      };
    });
    expect(table.right).toBeLessThanOrEqual(width);
    expect(table.lastColumn).toBeLessThanOrEqual(table.right + 1);
  }
  expect(fixture.unexpected).toEqual([]);
});
