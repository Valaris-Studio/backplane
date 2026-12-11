// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test, type Page } from "@playwright/test";

async function tabHidden(page: Page, hidden: boolean) {
  await page.evaluate((isHidden) => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: isHidden,
    });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: isHidden ? "hidden" : "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

for (const view of ["list", "detail"]) {
  test(`decision answer draft in the ${view} survives tab changes only with fresh access`, async ({
    page,
    baseURL,
  }) => {
    const source = {
      id: "question-one",
      workspace: "lab",
      board_id: "board",
      source_type: "card",
      source_id: "card",
      question: "Release today?",
      sender_name: "Sender",
      responder_id: "responder",
      responder_name: "Responder",
      board_frozen: false,
    };
    const other = { ...source, id: "question-two", question: "Which version?" };
    const detailPath =
      "/workspaces/lab/boards/board/decision-requests/question-one";
    let identity = "responder";
    let hasAccess = true;
    let pauseReads: Promise<void> | undefined;
    await page.route(new URL(baseURL!).origin + "/api/**", async (route) => {
      const path = new URL(route.request().url()).pathname.slice(4);
      if (path === "/me")
        return route.fulfill({
          json: {
            id: identity,
            name: identity,
            email: identity + "@example.test",
          },
        });
      if (path === "/workspaces")
        return route.fulfill({ json: [{ id: "w", slug: "lab", name: "Lab" }] });
      const allowed = hasAccess && source.responder_id === identity;
      if (path === detailPath) {
        await pauseReads;
        return allowed
          ? route.fulfill({ json: source })
          : route.fulfill({ status: 404, json: {} });
      }
      if (path === "/me/resolution-center") {
        await pauseReads;
        return route.fulfill({
          json: {
            checked_at: "2026-12-10T12:00:00Z",
            watches: { status: "complete", items: [] },
            approvals: { status: "complete", items: [] },
            questions:
              view === "detail"
                ? { status: "truncated", items: [], next_cursor: "more" }
                : { status: "complete", items: allowed ? [source, other] : [] },
          },
        });
      }
      if (path === "/auth/setup-status")
        return route.fulfill({ json: { needs_setup: false } });
      if (path === "/auth/modes")
        return route.fulfill({
          json: { password_enabled: false, oidc_enabled: false },
        });
      return route.fulfill({ json: [] });
    });
    await page.goto(
      "/-/resolution-center" +
        (view === "detail"
          ? "?question=question-one&workspace=lab&board=board"
          : ""),
    );
    const field = (question: string) =>
      page
        .getByRole("article")
        .filter({ hasText: question })
        .getByLabel("Your answer");
    const input = field(source.question);
    const draft = "  Wait until Friday.\nCheck the release notes.  ";
    await input.fill(draft);
    await tabHidden(page, true);
    await expect(input).toHaveCount(0);
    let release!: () => void;
    pauseReads = new Promise((resolve) => {
      release = resolve;
    });
    const rechecking = page.waitForRequest(
      (r) =>
        new URL(r.url()).pathname ===
        "/api" + (view === "list" ? "/me/resolution-center" : detailPath),
    );
    await tabHidden(page, false);
    await rechecking;
    await expect(input).toHaveCount(0);
    pauseReads = undefined;
    release();
    await expect(input).toHaveValue(draft);
    if (view === "list") await expect(field(other.question)).toHaveValue("");

    await tabHidden(page, true);
    await expect(input).toHaveCount(0);
    hasAccess = false;
    const sourceCheck =
      view === "detail"
        ? page.waitForResponse(
            (r) =>
              new URL(r.url()).pathname === "/api" + detailPath &&
              r.status() === 404,
          )
        : undefined;
    await tabHidden(page, false);
    await sourceCheck;
    await expect(
      page.getByText("No decisions need your answer."),
    ).toBeVisible();
    await expect(input).toHaveCount(0);
    hasAccess = true;
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(input).toHaveValue("");

    await input.fill(draft);
    await tabHidden(page, true);
    await expect(input).toHaveCount(0);
    identity = "second-account";
    await tabHidden(page, false);
    await expect(
      page.getByText("No decisions need your answer."),
    ).toBeVisible();
    await expect(input).toHaveCount(0);
    await tabHidden(page, true);
    await expect(page.getByText("No decisions need your answer.")).toHaveCount(
      0,
    );
    identity = "responder";
    await tabHidden(page, false);
    await expect(input).toHaveValue("");
    await input.fill(draft);
    await page.reload();
    await expect(input).toHaveValue("");
  });
}
