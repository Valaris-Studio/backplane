// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test } from "@playwright/test";
import en from "../src/i18n/locales/en.json" with { type: "json" };
import { cardA, cardHref, installCardNavigationFixture } from "./fixtures/uxc-card-navigation-review";
import { installPublicationFixture, publicationNotes, publicationOwner, publicationRoute } from "./fixtures/uxc-publication-fixture";

test.use({ reducedMotion: "reduce", serviceWorkers: "block", viewport: { width: 1640, height: 900 } });

for (const kind of ["note", "card"] as const) {
  test(`a refused ${kind} request stays with its open sheet when the controls move`, async ({ page }) => {
    const fixture = kind === "note"
      ? await installPublicationFixture(page, "en")
      : await installCardNavigationFixture(page);
    const owner = kind === "note" ? publicationOwner : "owner";
    const previews: unknown[] = [];
    let confirmations = 0;
    await page.route("**/api/**", route => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      if (pathname === "/api/me") {
        return route.fulfill({ json: { id: owner, name: "Alex", email: "alex@example.test", decision_requests_available: true } });
      }
      if (pathname.endsWith("/members")) {
        return route.fulfill({ json: [
          { user_id: owner, name: "Alex", email: "alex@example.test", role: "member" },
          { user_id: "ana", name: "Ana", email: "ana@example.test", role: "member" },
        ] });
      }
      if (pathname.endsWith("/question-count")) return route.fulfill({ json: { count: 0 } });
      if (pathname.endsWith("/decision-requests")) return route.fulfill({ json: { items: [] } });
      if (pathname.endsWith("/decision-requests/previews")) {
        const body = request.postDataJSON();
        previews.push(body);
        return route.fulfill({ json: { ...body, id: String(previews.length), source_title: "Review" } });
      }
      if (/\/previews\/\d+\/confirm$/.test(pathname)) {
        confirmations++;
        return route.fulfill({ status: 429, json: { error_code: "decision_limit_reached" } });
      }
      if (/\/previews\/\d+$/.test(pathname) && request.method() === "DELETE") return route.fulfill({ status: 204 });
      return route.fallback();
    });
    if (kind === "note") {
      await page.goto(publicationRoute);
      await page.getByRole("link", { name: publicationNotes.ui.title, exact: true }).click();
    } else {
      await page.goto(cardHref(cardA));
    }
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const question = page.getByRole("textbox", { name: en.decision.question, exact: true });
    await button(en.decision.request).click();
    await question.fill("Can we ship?");
    await page.getByLabel(en.decision.recipient).click();
    await page.getByRole("option", { name: /Ana/ }).click();
    await button(en.decision.send).click();
    await expect(page.getByRole("alert")).toHaveText(en.decision.limit);
    await question.fill("Can we ship on Friday?");
    await button(en.decision.keepDraft).click();
    const resume = button(en.decision.resumeDraft);
    await expect(resume).toBeVisible();
    const handle = page.getByRole("dialog").getByRole("separator");
    await expect(handle).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(handle).toHaveCount(0);
    await expect(resume).toBeVisible({ timeout: 3000 });
    await resume.click();
    await expect(question).toHaveValue("Can we ship on Friday?");
    await expect(page.getByLabel(en.decision.recipient)).toContainText("Ana");
    await expect(button(en.decision.send)).toBeEnabled();
    expect(previews.at(-1)).toMatchObject({ question: "Can we ship on Friday?", responder_id: "ana" });
    expect(confirmations).toBe(1);
    expect(fixture.unexpected).toEqual([]);
  });
}
