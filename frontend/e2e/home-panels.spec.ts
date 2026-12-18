// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test } from "@playwright/test";
import { installOwnerDiscoveryFixture, workspaces } from "./fixtures/a03-owner-discovery";
import { slug } from "./fixtures/session-window-fixture";

test.use({ storageState: { cookies: [], origins: [] }, reducedMotion: "reduce", serviceWorkers: "block" });

for (const width of [390, 1024, 1440]) {
  test(`home panels at ${width} keep workspaces reachable, separate links and restore focus`, async ({ page, baseURL }) => {
    test.skip(!baseURL || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL).hostname), "Loopback fixture only");
    await page.setViewportSize({ width, height: 844 });
    const fixture = await installOwnerDiscoveryFixture(page, "es");
    await page.route("**/api/me/activity-trend?*", route => route.fulfill({ json: {
      timezone: "UTC", workspace_created_on: "2026-01-01",
      days: Array.from({ length: 30 }, (_, i) => "2026-06-" + String(i + 1).padStart(2, "0")),
      families: ["cards", "moves", "notes", "runs", "setup", "people", "other"].map(key => ({ key })),
      actors: [{ key: "user:u1", kind: "user", name: "Jo", total: 3 }],
      cells: [[1, 0, 0, 1], [2, 1, 0, 2]], total: 3, previous: { start: "2026-05-02", end: "2026-05-31", cells: [] },
    } }));
    await page.goto("/");
    await expect(page.getByTestId("trend-total")).toHaveText("3");
    const row = page.locator("[data-workspace-row]").filter({ hasText: workspaces[0]!.name });
    const preview = row.locator("button[data-preview]");
    await expect(row.getByRole("link")).toHaveAttribute("href", "/" + slug);
    await expect(page.locator('[role="separator"][aria-orientation="vertical"]')).toHaveCount(width >= 941 ? 2 : 0);
    await page.evaluate(() => document.fonts.ready);
    expect.soft((await row.boundingBox())!.y).toBeLessThan(760);
    const box = (await row.boundingBox())!;
    await row.click({ position: { x: box.width - 12, y: box.height / 2 } });
    await expect(page.getByRole("complementary").getByRole("heading", { name: workspaces[0]!.name })).toBeVisible();
    await page.locator("aside button").first().click();
    await expect(preview).toBeFocused({ timeout: 1500 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(fixture.unexpected).toEqual([]);
  });
}

test("grouped counts never squeeze a name or turn the row into a link", async ({ page, baseURL }) => {
  test.skip(!baseURL || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL).hostname), "Loopback fixture only");
  const fixture = await installOwnerDiscoveryFixture(page, "es");
  const counts = [104, 28, 12, 7, 1, 0];
  const records = counts.map((_, i) => ({ ...workspaces[0], id: "ws-" + i, slug: "space-" + i, name: "Space " + i }));
  await page.route("**/api/workspaces", route => route.fulfill({ json: records }));
  await page.route("**/api/me", route => route.fulfill({ json: {
    id: "owner", name: "Synthetic operator", email: "operator@example.test", decision_requests_available: true,
  } }));
  await page.route("**/api/me/resolution-center/question-count", route => route.fulfill({ json: { count: 152 } }));
  await page.route("**/api/me/resolution-center/question-counts", route => route.fulfill({ json: {
    status: "complete", checked_at: "2026-12-17T00:00:00Z", total: 152,
    counts: Object.fromEntries(records.map((record, i) => [record.slug, counts[i]])),
  } }));
  await page.goto("/");
  const rows = page.locator("[data-workspace-row]");
  const badges = rows.locator("a[href*='?scope=']");
  await expect(badges).toHaveText(["104", "28", "12", "7", "1"]);
  await page.evaluate(() => document.fonts.ready);
  for (const width of [360, 390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const row = rows.first();
    await expect(row).toBeVisible();
    await expect.poll(async () => (await row.locator("th").boundingBox())!.width, { timeout: 1800 }).toBeGreaterThan(110);
    const badge = (await badges.first().boundingBox())!;
    const box = (await row.boundingBox())!;
    expect(box.x + box.width - badge.x - badge.width).toBeLessThan(12);
  }
  expect(fixture.unexpected).toEqual([]);
});
