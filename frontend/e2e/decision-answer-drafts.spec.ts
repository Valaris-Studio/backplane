// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test, type Page } from "@playwright/test";
import en from "../src/i18n/locales/en.json" with { type: "json" };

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
  test(`decision answer draft opened from the ${view} survives tab changes only with fresh access`, async ({
    page,
    baseURL,
  }) => {
    const source = {
      id: "question-one",
      workspace: "lab",
      board_id: "board",
      source_type: "card",
      source_id: "card",
      source_title: "Release",
      question: "Release today?",
      sender_id: "sender",
      sender_name: "Sender",
      responder_id: "responder",
      responder_name: "Responder",
      board_frozen: false,
      sent_at: "2026-12-10T11:00:00Z",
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
      const selected = [source, other].find(
        (q) =>
          path === `/workspaces/lab/boards/board/decision-requests/${q.id}`,
      );
      if (selected) {
        await pauseReads;
        return allowed
          ? route.fulfill({ json: selected })
          : route.fulfill({ status: 404, json: {} });
      }
      if (path === "/me/resolution-center") {
        await pauseReads;
        return route.fulfill({
          json: {
            checked_at: "2026-12-10T12:00:00Z",
            watches: { status: "complete", items: [] },
            approvals: { status: "complete", items: [] },
            sent_questions: { status: "complete", items: [], total: 0 },
            paused_questions: {
              status: "complete",
              items: allowed && source.board_frozen ? [source] : [],
            },
            question_history: { status: "complete", items: [], total: 0 },
            questions:
              view === "detail"
                ? { status: "truncated", items: [], next_cursor: "more" }
                : {
                    status: "complete",
                    items: allowed
                      ? source.board_frozen
                        ? [other]
                        : [source, other]
                      : [],
                  },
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
    const openQuestion = (name: string) =>
      page.getByRole("link", { name, exact: true }).click();
    const backToList = () =>
      page.getByRole("link", { name: en.resolution.backToDecisions }).click();
    if (view === "list") await openQuestion(source.question);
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
      (r) => new URL(r.url()).pathname === "/api" + detailPath,
    );
    await tabHidden(page, false);
    await rechecking;
    await expect(input).toHaveCount(0);
    pauseReads = undefined;
    release();
    await expect(input).toHaveValue(draft);
    if (view === "list") {
      await backToList();
      await openQuestion(other.question);
      await expect(field(other.question)).toHaveValue("");
      await backToList();
      await openQuestion(source.question);
      await expect(input).toHaveValue(draft);
    }

    if (view === "list") {
      source.board_frozen = true;
      await backToList();
      await expect(
        page.getByRole("heading", { name: en.resolution.pausedQuestions }),
      ).toBeVisible();
      await openQuestion(source.question);
      await expect(
        page.getByText(en.decision.frozen, { exact: true }),
      ).toBeVisible();
      await expect(input).toHaveCount(0);
      source.board_frozen = false;
      await backToList();
      await openQuestion(source.question);
      await expect(input).toHaveValue(draft);
    }

    await tabHidden(page, true);
    await expect(input).toHaveCount(0);
    hasAccess = false;
    const sourceCheck = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api" + detailPath && r.status() === 404,
    );
    await tabHidden(page, false);
    await sourceCheck;
    await expect(
      page.getByText(en.resolution.accessUnavailable, { exact: true }),
    ).toBeVisible();
    await expect(input).toHaveCount(0);
    hasAccess = true;
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(input).toHaveValue("");

    await input.fill(draft);
    await tabHidden(page, true);
    await expect(input).toHaveCount(0);
    identity = "second-account";
    const secondAccount = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api" + detailPath && r.status() === 404,
    );
    await tabHidden(page, false);
    await secondAccount;
    await expect(
      page.getByText(en.resolution.accessUnavailable, { exact: true }),
    ).toBeVisible();
    await expect(input).toHaveCount(0);
    await tabHidden(page, true);
    await expect(page.getByRole("article")).toHaveCount(0);
    identity = "responder";
    await tabHidden(page, false);
    await expect(input).toHaveValue("");
    await input.fill(draft);
    await page.reload();
    await expect(input).toHaveValue("");
  });
}
