// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { openDecisionPerson } from "./fixtures/decision-person";
import es from "../src/i18n/locales/es.json" with { type: "json" };

test("card tabs keep edits and source history opens each authorized decision", async ({ browser, baseURL }, info) => {
  const file = process.env.BACKPLANE_E2E_RESOLUTION_FIXTURE;
  test.skip(!file, "Requires the disposable card-view fixture");
  const data = JSON.parse(readFileSync(file!, "utf8"));
  test.skip(!data.workspaceNote, "Requires paged source history");
  const person = await openDecisionPerson(browser, baseURL!, data.sender, "es");
  const board = `/${data.slug}/boards/${data.board}`;
  const cardUrl = `${board}/kanban?card=${data.card}`;
  await person.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  await person.goto(cardUrl);
  const savedTitle = "Preparar la guía de entrega";
  const card = person.getByRole("dialog", { name: savedTitle, exact: true });
  const tabs = card.getByRole("tablist");
  await expect(tabs.getByRole("tab")).toHaveText(["Tarjeta", "Relacionado", "Ejecución"]);
  const title = card.getByRole("textbox", { name: es.cards.titleLabel, exact: true });
  await expect(title).toHaveValue(savedTitle);
  const body = card.locator(".ProseMirror");
  await expect(body).toHaveText("Revisar los criterios de aceptación.");
  await expect(card.getByRole("button", { name: es.decision.request, exact: true })).toBeEnabled();
  await person.evaluate(() => document.fonts.ready.then(() => undefined));
  await person.screenshot({ path: info.outputPath("card-desktop.png"), animations: "disabled" });
  const draft = "Preparar la guía de entrega mañana";
  await title.fill(draft);
  const firstTab = tabs.getByRole("tab", { name: "Tarjeta", exact: true });
  await firstTab.focus();
  await person.keyboard.press("ArrowRight");
  await expect(tabs.getByRole("tab", { name: "Relacionado" })).toBeFocused();
  await expect(card.getByRole("tabpanel", { name: "Relacionado" })).toBeVisible();
  await person.keyboard.press("End");
  await expect(card.getByRole("tabpanel", { name: "Ejecución" })).toBeVisible();
  await person.keyboard.press("Home");
  await expect(firstTab).toBeFocused();
  await expect(title).toHaveValue(draft);
  await person.keyboard.press("Escape");
  const guard = person.getByRole("alertdialog");
  await guard.getByRole("button", { name: es.unsavedChanges.keepEditing }).click();
  await expect(title).toHaveValue(draft);
  await title.fill(savedTitle);
  await card.getByRole("heading", { name: es.cards.descriptionLabel, exact: true }).click();
  await person.emulateMedia({ colorScheme: "dark" });
  for (const width of [320, 390]) {
    await person.setViewportSize({ width, height: 844 });
    await expect(firstTab).toBeInViewport();
    const save = card.getByRole("button", { name: es.common.save, exact: true });
    await expect(save).toBeInViewport({ ratio: 1 });
    const saveLeft = await save.evaluate(el => el.getBoundingClientRect().left);
    for (const name of [es.decision.request, es.decision.viewMany]) {
      const action = card.getByRole("button", { name, exact: true });
      await expect(action).toHaveCSS("height", "48px");
      await expect(action).toBeInViewport({ ratio: 1 });
      const rect = await action.evaluate(el => ({
        overflowX: el.scrollWidth - el.clientWidth,
        overflowY: el.scrollHeight - el.clientHeight,
        right: el.getBoundingClientRect().right,
      }));
      expect(rect.overflowX).toBeLessThanOrEqual(1);
      expect(rect.overflowY).toBeLessThanOrEqual(1);
      expect(rect.right).toBeLessThanOrEqual(saveLeft);
    }
    await person.screenshot({
      path: info.outputPath(width === 390 ? "card-mobile.png" : "card-mobile-320.png"),
      animations: "disabled",
    });
  }

  const toolbar = card.getByRole("toolbar", { name: es.editor.toolbar });
  await expect(toolbar).toBeHidden();
  const paragraph = body.getByText("Revisar los criterios de aceptación.", { exact: true });
  const line = await paragraph.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rect = range.getBoundingClientRect();
    return { start: rect.left + 0.25, end: rect.right + 1, y: rect.top + rect.height / 2 };
  });
  await person.mouse.move(line.start, line.y);
  await person.mouse.down();
  await person.mouse.move(line.end, line.y, { steps: 12 });
  await person.mouse.up();
  await expect(toolbar).toBeVisible();
  const quote = await person.evaluate(() => getSelection()?.toString());
  expect(quote).toBe("Revisar los criterios de aceptación.");
  await card.getByRole("button", { name: es.decision.request, exact: true }).click();
  const question = person.getByRole("textbox", { name: es.decision.question });
  await expect(question).toHaveValue(quote!);
  await person.getByRole("dialog").filter({ has: question }).getByRole("button", { name: es.common.cancel }).click();

  for (const url of [cardUrl, `${board}/notes?note=${data.note}`, `/${data.slug}/notes?note=${data.workspaceNote}`]) {
    if (url !== cardUrl) await person.goto(url);
    const many = person.getByRole("button", { name: es.decision.viewMany, exact: true });
    await expect(many).toBeVisible();
    const request = person.getByRole("button", { name: es.decision.request, exact: true });
    const style = (el: Element) => [getComputedStyle(el).fontSize, el.getBoundingClientRect().height];
    expect(await many.evaluate(style)).toEqual(await request.evaluate(style));
    await many.click();
    const picker = person.getByRole("dialog", { name: es.decision.history, exact: true });
    const first = picker.getByRole("link").filter({ hasText: "¿Publicamos la revisión 1?" });
    if (url === cardUrl) {
      await expect(picker.getByRole("link")).toHaveCount(50);
      await expect(first).toHaveCount(0);
      await picker.getByRole("button", { name: es.decision.loadOlder }).click();
    } else {
      await expect(picker.getByRole("link")).toHaveCount(2);
    }
    await expect(first).toBeVisible();
    expect(await picker.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if (url.endsWith(data.workspaceNote)) {
      await person.screenshot({ path: info.outputPath("note-requests-mobile.png"), animations: "disabled" });
    }
    await first.click();
    await expect(person.getByRole("article").getByText("Revisión 1 aprobada.")).toBeVisible();
  }
  const other = await openDecisionPerson(browser, baseURL!, data.peer, "es");
  const authorizedPage = other.waitForResponse(res => {
    const url = new URL(res.url());
    return url.pathname.endsWith("/decision-requests") && url.searchParams.get("source_id") === data.card;
  });
  await other.goto(cardUrl);
  expect((await (await authorizedPage).json()).items).toEqual([]);
  await expect(other.getByRole("button", { name: es.decision.viewMany })).toHaveCount(0);
  await expect(other.getByRole("link", { name: es.decision.view, exact: true })).toHaveCount(0);
  await Promise.all([person, other].map(page => page.context().close()));
});
