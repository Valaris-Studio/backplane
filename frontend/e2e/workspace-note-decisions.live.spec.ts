// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import en from "../src/i18n/locales/en.json" with { type: "json" };
import es from "../src/i18n/locales/es.json" with { type: "json" };
import pt from "../src/i18n/locales/pt-BR.json" with { type: "json" };

import { openDecisionPerson } from "./fixtures/decision-person";

test.use({ trace: "off" });

test("both participants find a saved workspace-note request from the bell and personal center", async ({
  browser,
  baseURL,
}) => {
  const file = process.env.BACKPLANE_E2E_RESOLUTION_FIXTURE;
  test.skip(!file, "Requires a disposable local workspace-note fixture");
  const data = JSON.parse(readFileSync(file!, "utf8"));
  test.skip(!data.recipientName, "Requires workspace-note decisions");
  const copy = { en, es, "pt-BR": pt }[data.locale as "en" | "es" | "pt-BR"];
  const center = "/-/resolution-center";
  const note = `/${data.slug}/notes?note=${data.note}`;
  const sender = await openDecisionPerson(
    browser,
    baseURL!,
    data.sender,
    data.locale,
    data.locale === "es",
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
  await Promise.all(
    [sender, responder].map((page) =>
      page.emulateMedia({ reducedMotion: "reduce" }),
    ),
  );
  if (data.locale === "pt-BR") {
    await responder.setViewportSize({ width: 320, height: 700 });
  }
  await sender.goto(note);
  const paragraph = sender
    .locator(".ProseMirror p")
    .filter({ hasText: data.ask });
  await expect(paragraph).toBeVisible();
  await paragraph.evaluate((el) => {
    const selection = window.getSelection()!;
    const range = document.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await sender
    .getByRole("button", { name: copy.decision.request, exact: true })
    .click();
  const review = sender.getByRole("textbox", { name: copy.decision.question });
  await expect(review).toHaveValue(new RegExp("Publish the workspace guide"));
  const confirmation = sender.getByRole("dialog").filter({ has: review });
  await expect(confirmation).toHaveCSS("opacity", "1");
  expect(
    await confirmation.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  const send = confirmation.getByRole("button", { name: copy.decision.send });
  await expect(send).toBeEnabled();
  await expect(send).toBeInViewport({ ratio: 1 });
  await sender.screenshot({
    animations: "disabled",
    path: test.info().outputPath("workspace-note-review.png"),
  });
  await send.click();
  const receipt = sender.getByRole("link", { name: copy.decision.view, exact: true });
  await expect(receipt).toBeVisible();
  const request = sender.getByRole("button", { name: copy.decision.request, exact: true });
  const controlStyle = (el: Element) => [getComputedStyle(el).fontSize, el.getBoundingClientRect().height];
  expect(await receipt.evaluate(controlStyle)).toEqual(await request.evaluate(controlStyle));
  await expect(receipt).toHaveCSS("text-decoration-line", "none");

  await sender.goto(center);
  const sent = sender.getByRole("region", {
    name: copy.resolution.sentQuestions,
  });
  await expect(
    sent.getByRole("link").filter({ hasText: data.ask }),
  ).toBeVisible();
  const openNote = copy.resolution.actionFor
    .replace("{{action}}", copy.resolution.openNote)
    .replace("{{name}}", data.title);
  await expect(
    sent.getByRole("link", { name: openNote, exact: true }),
  ).toHaveAttribute("href", note);
  await responder.goto("/" + data.slug + "/notes");
  await responder
    .getByRole("button", {
      name: copy.notifications.bellAria.replace("{{count}}", "1"),
    })
    .tap();
  const notification = responder.getByRole("dialog", {
    name: copy.notifications.title,
  });
  const notice = notification.getByRole("link", {
    name: copy.notifications.open,
  });
  await expect(notice).toBeInViewport({ ratio: 1 });
  await expect(notification).toHaveCSS("opacity", "1");
  await responder.screenshot({
    animations: "disabled",
    path: test.info().outputPath("workspace-notification-mobile.png"),
  });
  await notice.click();
  await expect(
    responder.getByRole("article").locator(".signal-prose > p").filter({ hasText: data.ask }),
  ).toBeVisible();
  const detailUrl = responder.url();
  const source = responder
    .getByRole("article")
    .getByRole("link", { name: data.title, exact: true });
  await expect(source).toHaveAttribute("href", note);
  expect(
    await responder.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await responder.screenshot({
    animations: "disabled",
    path: test.info().outputPath("workspace-decision-mobile.png"),
  });
  await source.click();
  await expect(
    responder.locator(".ProseMirror p").filter({ hasText: data.ask }),
  ).toBeVisible();
  await responder.goBack();
  await expect(responder).toHaveURL(detailUrl);
  const answer = "The workspace guide is ready.";
  await responder.getByLabel(copy.decision.yourAnswer).fill(answer);
  await responder
    .getByRole("button", { name: copy.decision.answer, exact: true })
    .click();
  await expect(responder.getByText(answer, { exact: true })).toBeVisible();
  const outcome = copy.decision.answeredBy.replace(
    "{{name}}",
    data.recipientName,
  );
  for (const participant of [sender, responder]) {
    await participant.goto(center);
    await participant
      .getByRole("link", { name: copy.resolution.decisionHistory })
      .click();
    await expect(participant.getByText(outcome, { exact: true })).toBeVisible();
    await participant.getByRole("link").filter({ hasText: data.ask }).click();
    await expect(participant.getByText(answer, { exact: true })).toBeVisible();
  }
  await peer.goto(note);
  await expect(
    peer.locator(".ProseMirror p").filter({ hasText: data.ask }),
  ).toBeVisible();
  await expect(
    peer.getByRole("link", { name: copy.decision.view }),
  ).toHaveCount(0);
  await peer.goto(detailUrl);
  await expect(
    peer.getByText(copy.resolution.accessUnavailable, { exact: true }),
  ).toBeVisible();
  await expect(peer.getByText(answer, { exact: true })).toHaveCount(0);
  await peer.goto(center);
  await peer
    .getByRole("link", { name: copy.resolution.decisionHistory })
    .click();
  await expect(
    peer.getByText(copy.resolution.emptyHistory, { exact: true }),
  ).toBeVisible();
  await Promise.all(
    [sender, responder, peer].map((page) => page.context().close()),
  );
});
