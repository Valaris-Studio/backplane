// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test } from "@playwright/test";
import { installOwnerDiscoveryFixture } from "./fixtures/a03-owner-discovery";
import { slug } from "./fixtures/session-window-fixture";

const center = "/-/resolution-center";

for (const variant of [
  { width: 1280, height: 800, locale: "en", title: "Resolution center", pending: "1 decision needs your answer", toggle: "Toggle sidebar" },
  { width: 820, height: 660, locale: "es", title: "Centro de resolución", pending: "1 decisión necesita tu respuesta", toggle: "Alternar barra lateral" },
  { width: 375, height: 667, locale: "pt-BR", title: "Central de resolução", pending: "1 decisão precisa da sua resposta", toggle: "Alternar barra lateral" },
]) {
  test(`personal navigation opens the center from Home and a workspace at ${variant.width}px`, async ({ page }) => {
    await page.setViewportSize({ width: variant.width, height: variant.height });
    await installOwnerDiscoveryFixture(page, variant.locale);
    await page.route("**/api/me", (route) => route.fulfill({ json: {
      id: "owner", name: "Synthetic operator", email: "operator@example.test", decision_requests_available: true,
    } }));
    await page.route(/\/api\/me\/resolution-center\/question-count(?:\?|$)/, (route) => {
      const workspace = new URL(route.request().url()).searchParams.get("workspace");
      return route.fulfill({ json: { count: workspace === slug ? 1 : 0, workspace } });
    });
    let reads = 0;
    await page.route(/\/api\/me\/resolution-center(?:\?|$)/, (route) => {
      reads++;
      return route.fulfill({ json: {
        checked_at: "2026-12-08T12:00:00Z",
        watches: { status: "complete", total: 0, items: [] },
        approvals: { status: "complete", items: [] },
        questions: { status: "unsupported" },
      } });
    });
    await page.goto("/");
    const link = page.getByRole("link", { name: variant.title, exact: true });
    await expect(link).toBeInViewport();
    await expect(link).toHaveText(variant.title);
    expect(reads).toBe(0);
    for (let i = 0; i < 8 && !(await link.evaluate((el) => document.activeElement === el)); i++) {
      await page.keyboard.press("Tab");
    }
    await expect(link).toBeFocused();
    await page.screenshot({ path: test.info().outputPath("home-center-link.png") });
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(center + "$"));
    await expect(page.getByRole("heading", { name: variant.title, exact: true })).toBeVisible();
    await expect.poll(() => reads).toBeGreaterThan(0);

    const readsBeforeWorkspace = reads;
    await page.goto(`/${slug}/notes`);
    if (variant.width < 768) {
      await expect(link).toHaveCount(0);
      await page.getByRole("button", { name: variant.toggle }).press("Enter");
    }
    const sidebar = page.getByRole("complementary");
    const entry = sidebar.getByRole("link", { name: variant.title + " " + variant.pending });
    await expect(entry).toBeInViewport();
    const workspaceCenter = center + "?scope=" + slug;
    await expect(entry).toHaveAttribute("href", workspaceCenter);
    if (variant.width === 820) await expect(entry).toHaveAttribute("title", variant.title);
    await expect(entry.getByText("1", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(variant.width);
    await page.screenshot({ path: test.info().outputPath("workspace-center-link.png") });
    expect(reads).toBe(readsBeforeWorkspace);
    await entry.press("Enter");
    await expect(page).toHaveURL((url) => url.pathname + url.search === workspaceCenter);
    const filter = page.getByRole("main").getByRole("combobox");
    await expect(filter).toHaveValue(slug);
    await filter.selectOption("");
    await expect(page).toHaveURL((url) => url.pathname === center && !url.search);
    await page.goBack();
    await expect(filter).toHaveValue(slug);
    await expect(page.getByRole("heading", { name: variant.title, exact: true })).toBeVisible();
  });
}
