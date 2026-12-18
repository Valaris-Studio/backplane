// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from "node:fs";
import en from "../src/i18n/locales/en.json" with { type: "json" };
import es from "../src/i18n/locales/es.json" with { type: "json" };
import pt from "../src/i18n/locales/pt-BR.json" with { type: "json" };
import { expect, test, type Page } from "@playwright/test";

import { openDecisionPerson } from "./fixtures/decision-person";

test.use({ trace: "off" });

test("request one decision from a saved card or note", async ({
  browser,
  baseURL,
}) => {
  const file = process.env.BACKPLANE_E2E_RESOLUTION_FIXTURE;
  test.skip(!file, "Requires the disposable DREQ board");
  const data = JSON.parse(readFileSync(file!, "utf8"));
  test.skip(!data.recipient, "Requires decision fixtures");
  const copy = { en, es, "pt-BR": pt }[data.locale as "en" | "es" | "pt-BR"];
  const sender = await openDecisionPerson(
    browser,
    baseURL!,
    data.sender,
    data.locale,
  );
  const responder = await openDecisionPerson(
    browser,
    baseURL!,
    data.recipient,
    data.locale,
    true,
  );
  const peer = await openDecisionPerson(
    browser,
    baseURL!,
    data.peer,
    data.locale,
  );
  const center = "/-/resolution-center";
  const historyLink = (page: Page) =>
    page.getByRole("link", {
      name: copy.resolution.decisionHistory,
      exact: true,
    });
  const goBack = (page: Page) =>
    page.getByRole("link", { name: copy.resolution.backToDecisions }).click();
  async function viewHistory(page: Page) {
    await page.goto(center);
    await historyLink(page).click();
  }
  for (const kind of ["card", "note"]) {
    const tab = kind === "card" ? "kanban" : "notes";
    await sender.goto(
      `/${data.slug}/boards/${data.board}/${tab}?${kind}=${data[kind]}`,
    );
    const paragraphs = sender
      .locator(".ProseMirror p")
      .filter({ hasText: `Ship the ${kind}?` });
    await expect(paragraphs).toHaveCount(2);
    async function openReview(occurrence: number) {
      await paragraphs.nth(occurrence).evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const selection = window.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
      });
      const preview = sender.waitForResponse(
        (res) =>
          res.url().endsWith("/decision-requests/previews") &&
          res.request().method() === "POST",
      );
      await sender
        .getByRole("button", { name: copy.decision.request, exact: true })
        .click();
      const response = await preview;
      expect(response.request().postDataJSON()).toMatchObject({
        selection: `@recipient,${occurrence === 0 ? "\n" : " "}Ship the ${kind}?`,
        occurrence,
      });
      expect(response.status()).toBe(201);
    }
    await openReview(0);
    await sender
      .getByRole("button", { name: copy.common.cancel, exact: true })
      .last()
      .click();
    await responder.goto("/-/resolution-center");
    await expect(responder.getByText(copy.decision.empty)).toBeVisible();
    await openReview(1);
    await expect(
      sender.getByRole("textbox", {
        name: copy.decision.question,
        exact: true,
      }),
    ).toHaveValue(new RegExp(`Ship the ${kind}`));
    await expect(
      sender.getByRole("button", { name: copy.decision.send }),
    ).toBeEnabled();
    await sender
      .getByRole("button", { name: copy.decision.send })
      .press("Enter");
    await expect(
      sender.getByRole("link", { name: copy.decision.view }),
    ).toBeVisible();
    const sourceUrl = sender.url();
    await sender.goto("/-/resolution-center");
    await sender.reload();
    // The scope is the product Select: a button named by its label and the scope it shows.
    const scope = sender.getByRole("button", {
      name: new RegExp(`^${copy.resolution.workspace}\\b`),
    });
    await expect(scope).toContainText(copy.resolution.allWorkspaces);
    const question = `Ship the ${kind}?`;
    const sent = sender.getByRole("region", {
      name: copy.resolution.sentQuestions,
    });
    const received = responder.getByRole("region", {
      name: copy.resolution.questions,
    });
    await expect(
      sent.getByRole("link").filter({ hasText: question }),
    ).toBeVisible();
    await expect(
      sender.getByText(copy.decision.empty, { exact: true }),
    ).toBeVisible();
    if (kind === "card") {
      // Playwright's API client does not pass through the page's identity route.
      const workspace = await sender.request.get(`/api/workspaces/${data.slug}`, {
        headers: { "X-User-Email": data.sender },
      });
      expect(workspace.ok()).toBe(true);
      const workspaceName: string = (await workspace.json()).name;
      expect(workspaceName).toBeTruthy();
      await scope.click();
      await sender
        .getByRole("listbox")
        .getByRole("option", { name: workspaceName, exact: true })
        .click();
      await expect(sender).toHaveURL(new RegExp(`[?&]scope=${data.slug}\\b`));
      await sent.getByRole("link").filter({ hasText: question }).click();
      await goBack(sender);
      await expect(scope).toContainText(workspaceName);
      await expect(
        sent.getByRole("link").filter({ hasText: question }),
      ).toBeVisible();
      await sender.screenshot({
        path: test.info().outputPath("sent-desktop.png"),
      });
    }
    await responder.goto("/");
    const badgeLink = responder
      .locator('a[href="/-/resolution-center"]')
      .first();
    await expect(badgeLink).toContainText("1");
    await badgeLink.click();
    if (kind === "card") {
      await expect(
        received.getByRole("link").filter({ hasText: question }),
      ).toBeVisible();
      expect(
        await responder.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      ).toBeLessThanOrEqual(1);
      await responder.screenshot({
        path: test.info().outputPath("received-mobile.png"),
      });
    }
    await received.getByRole("link").filter({ hasText: question }).click();
    await peer.goto("/-/resolution-center");
    await expect(peer.getByText(copy.decision.empty)).toBeVisible();
    await expect(peer.getByText(question, { exact: false })).toHaveCount(0);
    if (kind === "card") {
      await responder
        .getByLabel(copy.decision.yourAnswer)
        .fill("Yes, ship it.");
      await responder
        .getByRole("button", { name: copy.decision.answer, exact: true })
        .click();
    } else {
      await responder
        .getByRole("button", { name: copy.decision.decline, exact: true })
        .tap();
    }
    const outcome = (
      kind === "card" ? copy.decision.answeredBy : copy.decision.declinedBy
    ).replace("{{name}}", "recipient");
    await expect(responder.getByText(outcome, { exact: true })).toBeVisible();
    await goBack(responder);
    await expect(responder.getByText(copy.decision.empty)).toBeVisible();
    for (const participant of [sender, responder]) {
      await viewHistory(participant);
      await expect(
        participant.getByText(outcome, { exact: true }),
      ).toBeVisible();
      await participant.getByRole("link").filter({ hasText: question }).click();
      await expect(
        participant.getByText(outcome, { exact: true }),
      ).toBeVisible();
      if (kind === "card")
        await expect(
          participant.getByText("Yes, ship it.", { exact: true }),
        ).toBeVisible();
      await goBack(participant);
      await expect(
        participant.getByText(outcome, { exact: true }),
      ).toBeVisible();
    }
    await viewHistory(peer);
    await expect(
      peer.getByText(copy.resolution.emptyHistory, { exact: true }),
    ).toBeVisible();
    await expect(peer.getByText(question, { exact: false })).toHaveCount(0);
    await sender.goto(sourceUrl);
    await sender.getByRole("link", { name: copy.decision.view }).click();
    await expect(
      sender.getByText(kind === "card" ? "Yes, ship it." : outcome, {
        exact: true,
      }),
    ).toBeVisible();

    if (kind === "card") {
      await sender.goto(
        `/${data.slug}/boards/${data.board}/${tab}?${kind}=${data[kind]}`,
      );
      await openReview(0);
      const sent = sender.waitForResponse(
        (response) =>
          response.url().endsWith("/confirm") &&
          response.request().method() === "POST",
      );
      await sender.getByRole("button", { name: copy.decision.send }).click();
      const confirmation = await sent;
      expect(confirmation.status()).toBe(201);
      const receipt = sender.getByRole("link", { name: copy.decision.view });
      const confirmedId = (await confirmation.json()).id;
      await expect(receipt).toBeVisible();
      const target = new URL((await receipt.getAttribute("href"))!, sender.url());
      expect(target.searchParams.get("question")).toBe(confirmedId);
      expect(target.searchParams.get("scope")).toBe(data.slug);
      await receipt.click();
      await sender
        .getByRole("button", { name: copy.decision.resolveRequest })
        .click();
      await sender
        .getByLabel(copy.decision.resolutionNote)
        .fill("The dates were agreed in planning.");
      await sender
        .getByRole("button", { name: copy.decision.markResolved })
        .click();
      const attribution = copy.decision.resolvedBy.replace("{{name}}", "ada");
      await expect(
        sender.getByText(attribution, { exact: true }),
      ).toBeVisible();
      await responder.goto(sender.url());
      await expect(
        responder.getByText(attribution, { exact: true }),
      ).toBeVisible();
      await expect(
        responder.getByText("The dates were agreed in planning."),
      ).toBeVisible();
      await goBack(responder);
      await expect(responder.getByText(copy.decision.empty)).toBeVisible();
      for (const participant of [sender, responder]) {
        await viewHistory(participant);
        await expect(
          participant.getByText(attribution, { exact: true }),
        ).toBeVisible();
        await expect(
          participant.getByRole("link").filter({ hasText: question }),
        ).toHaveCount(2);
      }
    }
  }
  await Promise.all(
    [sender, responder, peer].map((page) => page.context().close()),
  );
});
