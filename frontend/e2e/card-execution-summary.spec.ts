// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test } from "@playwright/test";
import { boardId, cardA, cardHref, cardNames, installCardNavigationFixture, slug } from "./fixtures/uxc-card-navigation-review";
import en from "../src/i18n/locales/en.json" with { type: "json" };

test("the open card follows a successor run when its execution history refreshes", async ({ page }) => {
  const fixture = await installCardNavigationFixture(page);
  const first = "50000000-0000-4000-8000-000000000001";
  const second = "50000000-0000-4000-8000-000000000002";
  const saved = fixture.cards.get(cardA)!;
  fixture.cards.set(cardA, { ...saved, active_execution_id: first });
  const original = { id: first, action: "Review delivery", status: "running", cards_affected: [cardA], completed_at: null as string | null, started_at: "2026-10-18T10:00:00Z" };
  let rows = [original];
  let reads = 0;
  const historyPath = `/api/workspaces/${slug}/executions`;
  await page.route(`**${historyPath}?**`, (route) => {
    if (new URL(route.request().url()).searchParams.get("card_id") !== cardA) return route.fallback();
    reads++;
    return route.fulfill({ json: rows });
  });
  await page.goto(cardHref(cardA));
  // The card sheet is named by the card it shows.
  const sheet = page.getByRole("dialog", { name: cardNames[cardA], exact: true });
  await sheet.getByRole("tab", { name: en.cards.sheet.execution }).click();
  const panel = sheet.getByRole("tabpanel", { name: en.cards.sheet.execution });
  await expect(panel.getByRole("link", { name: original.action, exact: true }))
    .toHaveAttribute("href", `/${slug}/runner/executions/${first}`);
  const priorReads = reads;
  const successor = { ...original, id: second, action: "Prepare release", started_at: "2026-10-18T10:10:00Z" };
  rows = [successor, { ...original, status: "completed", completed_at: successor.started_at }];
  await expect.poll(() => Boolean(fixture.socket)).toBe(true);
  fixture.socket!.send(JSON.stringify({
    event: "execution.started", event_id: "synthetic-successor", timestamp: successor.started_at,
    payload: { board_id: boardId, execution_id: second, cards_affected: [cardA] },
  }));
  await expect.poll(() => reads).toBeGreaterThan(priorReads);
  const current = panel.getByRole("link", { name: successor.action, exact: true });
  await expect(current).toHaveAttribute("href", `/${slug}/runner/executions/${second}`);
  await expect(panel.getByRole("link", { name: original.action, exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp("card=" + cardA));
});
