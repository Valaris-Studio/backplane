// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from "node:fs";
import en from "../src/i18n/locales/en.json" with { type: "json" };
import es from "../src/i18n/locales/es.json" with { type: "json" };
import pt from "../src/i18n/locales/pt-BR.json" with { type: "json" };
import { expect, test } from "@playwright/test";

test("request one decision from a saved card or note", async ({
  browser,
  baseURL,
}) => {
  const file = process.env.BACKPLANE_E2E_RESOLUTION_FIXTURE;
  test.skip(!file, "Requires the disposable DREQ board");
  const data = JSON.parse(readFileSync(file!, "utf8"));
  test.skip(!data.recipient, "Requires decision fixtures");
  const copy = { en, es, "pt-BR": pt }[data.locale as "en" | "es" | "pt-BR"];
  const origin = new URL(baseURL!);
  expect(["localhost", "127.0.0.1"]).toContain(origin.hostname);
  async function person(email: string, narrow = false) {
    const context = await browser.newContext({
      baseURL,
      hasTouch: narrow,
      viewport: narrow ? { width: 390, height: 844 } : undefined,
    });
    await context.addInitScript(
      (locale) => localStorage.setItem("i18n-lang", locale),
      data.locale,
    );
    await context.route(origin.origin + "/api/**", (route) =>
      route.continue({
        headers: { ...route.request().headers(), "x-user-email": email },
      }),
    );
    return context.newPage();
  }
  const sender = await person(data.sender);
  const responder = await person(data.recipient, true);
  const peer = await person(data.peer);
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
    await responder.goto("/");
    const badgeLink = responder
      .locator('a[href="/-/resolution-center"]')
      .first();
    await expect(badgeLink).toContainText("1");
    await badgeLink.click();
    await expect(
      responder.getByText(`Ship the ${kind}?`, { exact: false }).first(),
    ).toBeVisible();
    await peer.goto("/-/resolution-center");
    await expect(peer.getByText(copy.decision.empty)).toBeVisible();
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
    await expect(responder.getByText(copy.decision.empty)).toBeVisible();
    await sender.reload();
    await sender.getByRole("link", { name: copy.decision.view }).click();
    await expect(
      sender.getByText(
        kind === "card" ? "Yes, ship it." : copy.decision.declined,
        { exact: true },
      ),
    ).toBeVisible();

    if (kind === "card") {
      await sender.goto(
        `/${data.slug}/boards/${data.board}/${tab}?${kind}=${data[kind]}`,
      );
      await openReview(0);
      const sent = sender.waitForResponse(
        (response) => response.url().endsWith("/confirm") && response.request().method() === "POST",
      );
      await sender.getByRole("button", { name: copy.decision.send }).click();
      const confirmation = await sent;
      expect(confirmation.status()).toBe(201);
      const receipt = sender.getByRole("link", { name: copy.decision.view });
      await expect(receipt).toHaveAttribute("href", new RegExp((await confirmation.json()).id + "$"));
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
      await expect(responder.getByText(copy.decision.empty)).toBeVisible();
    }
  }
});
