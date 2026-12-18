// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test } from "@playwright/test";
import en from "../src/i18n/locales/en.json" with { type: "json" };
import es from "../src/i18n/locales/es.json" with { type: "json" };
import pt from "../src/i18n/locales/pt-BR.json" with { type: "json" };
import { installOwnerDiscoveryFixture, workspaces } from "./fixtures/a03-owner-discovery";
import { slug } from "./fixtures/session-window-fixture";

const center = "/-/resolution-center";
const catalogs: Record<string, typeof en> = { en, es, "pt-BR": pt };

for (const variant of [
  { width: 1280, height: 800, locale: "en", title: "Resolution center", pending: "1 decision needs your answer", mobileNav: "Main sections", more: "More" },
  { width: 820, height: 660, locale: "es", title: "Centro de resolución", pending: "1 decisión necesita tu respuesta", mobileNav: "Secciones principales", more: "Más" },
  { width: 375, height: 667, locale: "pt-BR", title: "Central de resolução", pending: "1 decisão precisa da sua resposta", mobileNav: "Seções principais", more: "Mais" },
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
    const sectionsRead: string[] = [];
    await page.route(/\/api\/me\/resolution-center(?:\?|$)/, (route) => {
      reads++;
      const params = new URL(route.request().url()).searchParams;
      sectionsRead.push(`${params.get("status")}:${params.get("section")}`);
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
    // Home lists what awaits the person's answer, so it reads exactly the center's active
    // questions and approvals; every other section loads only once the center is opened.
    const awaitingSections = ["active:approvals", "active:questions"];
    await expect.poll(() => [...new Set(sectionsRead)].sort()).toEqual(awaitingSections);
    const homeReads = reads;
    for (let i = 0; i < 8 && !(await link.evaluate((el) => document.activeElement === el)); i++) {
      await page.keyboard.press("Tab");
    }
    await expect(link).toBeFocused();
    await page.screenshot({ path: test.info().outputPath("home-center-link.png") });
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(center + "$"));
    await expect(page.getByRole("heading", { name: variant.title, exact: true })).toBeVisible();
    await expect.poll(() => reads).toBeGreaterThan(homeReads);

    const readsBeforeWorkspace = reads;
    await page.goto(`/${slug}/notes`);
    if (variant.width < 768) {
      await expect(link).toHaveCount(0);
      // The compact phone bar has no rail toggle: the bottom bar's "More" opens the full rail.
      await page.getByRole("navigation", { name: variant.mobileNav }).getByRole("button", { name: variant.more, exact: true }).press("Enter");
    }
    const sidebar = page.getByRole("complementary");
    const entry = sidebar.getByRole("link", { name: variant.title + " " + variant.pending });
    await expect(entry).toBeInViewport();
    const workspaceCenter = center + "?scope=" + slug;
    await expect(entry).toHaveAttribute("href", workspaceCenter);
    await expect(entry.getByText("1", { exact: true })).toBeVisible();
    if (variant.width === 820) {
      // The collapsed rail names its icon-only entries in a tooltip on hover and focus.
      await entry.hover();
      await expect(page.getByRole("tooltip", { name: variant.title, exact: true })).toBeVisible();
      await page.mouse.move(variant.width - 1, variant.height - 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(variant.width);
    await page.screenshot({ path: test.info().outputPath("workspace-center-link.png") });
    expect(reads).toBe(readsBeforeWorkspace);
    await entry.press("Enter");
    await expect(page).toHaveURL((url) => url.pathname + url.search === workspaceCenter);
    // The accessible name includes the field label and the selected workspace.
    const labels = catalogs[variant.locale]!.resolution;
    const workspaceName = workspaces.find((workspace) => workspace.slug === slug)!.name;
    const filter = page.getByRole("main").getByRole("button", { name: `${labels.workspace} ${workspaceName}`, exact: true });
    await expect(filter).toHaveText(workspaceName);
    await filter.click();
    await page.getByRole("option", { name: labels.allWorkspaces, exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === center && !url.search);
    await page.goBack();
    await expect(filter).toHaveText(workspaceName);
    await expect(page.getByRole("heading", { name: variant.title, exact: true })).toBeVisible();
  });
}
