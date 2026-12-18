// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test, type Page } from "@playwright/test";
import { publicationOwner, publicationRoute } from "./fixtures/uxc-publication-fixture";
import { historyNote, installHistoryFixture, revisionDetail } from "./note-history-fixtures";

test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: "block" });

const noteURL = `${publicationRoute}?note=${historyNote.id}`;
const savedParagraph = (revision: number) => `Synthetic long note paragraph 1: revision ${revision}.`;

// A note link opens the note for reading; "Edit" turns the same sheet into the editor.
const readingSheet = (page: Page, revision: number) =>
  page.getByRole("dialog", { name: `Note ${revisionDetail(revision).title}`, exact: true });

async function plainNoteAt(page: Page, currentRevision: number) {
  const fixture = await installHistoryFixture(page, "en", { currentRevision, workspaceScoped: true });
  await page.goto(noteURL);
  await expect(readingSheet(page, currentRevision)).toContainText(savedParagraph(currentRevision));
  return fixture;
}

test("ordinary note links keep opening the current saved body", async ({ page }) => {
  const fixture = await plainNoteAt(page, 3);
  await expect(readingSheet(page, 3)).not.toContainText(savedParagraph(2));
  await readingSheet(page, 3).getByRole("button", { name: "Edit", exact: true }).click();
  const editor = page.locator(".tiptap[contenteditable=true]");
  await expect(editor).toContainText(savedParagraph(3));
  await expect(editor).not.toContainText(savedParagraph(2));
  expect(fixture.unexpected).toEqual([]);
});

test("a copied revision remains readable in a fresh browser after a newer edit", async ({ page, browser }) => {
  let copied = "";
  await page.exposeFunction("recordRevisionCopy", (text: string) => { copied = text; });
  // Capture the clipboard payload without overwriting the operator's clipboard.
  await page.addInitScript(() => {
    const recordingWindow = window as Window & { recordRevisionCopy: (text: string) => Promise<void> };
    Object.defineProperty(navigator, "clipboard", { value: { writeText: recordingWindow.recordRevisionCopy } });
  });
  const author = await plainNoteAt(page, 2);
  await page.getByRole("button", { name: "History", exact: true }).click();
  const history = page.getByRole("dialog", { name: /history/i });
  await history.getByRole("button", { name: /^Revision 2\b/ }).click();
  await expect(history).toContainText(savedParagraph(2));
  await history.getByRole("button", { name: /copy.*link.*revision/i }).click();
  await expect.poll(() => copied).not.toBe("");
  const target = new URL(copied);
  expect(target.origin).toBe(new URL(page.url()).origin);
  expect(target.pathname).toBe(publicationRoute);
  expect(target.searchParams.get("note")).toBe(historyNote.id);
  expect(target.searchParams.get("revision")).toBe("2");
  expect(author.unexpected).toEqual([]);

  const recipient = await browser.newContext({ serviceWorkers: "block" });
  try {
    const fresh = await recipient.newPage();
    const reader = await installHistoryFixture(fresh, "en", { currentRevision: 3, workspaceScoped: true });
    await fresh.goto(copied);
    await expect(fresh.getByText(savedParagraph(2), { exact: true }).first()).toBeVisible();
    await expect(fresh.getByText(savedParagraph(3), { exact: true })).not.toBeVisible();
    await expect(fresh.locator("[contenteditable=true]:visible")).toHaveCount(0);
    await fresh.getByRole("button", { name: /current saved|compare.*(?:current|latest)/i }).click();
    await expect(fresh.getByText(savedParagraph(2), { exact: true }).first()).toBeVisible();
    await expect(fresh.getByText(savedParagraph(3), { exact: true }).first()).toBeVisible();
    await expect.poll(() => reader.historyRequests.some((read) => read.from === 2 && read.to === 3)).toBe(true);

    reader.historyStatus = 403;
    await expect.poll(() => reader.sockets.size).toBeGreaterThan(0);
    for (const socket of reader.sockets) {
      socket.send(JSON.stringify({
        event: "activity.member.removed_member", event_id: "revision-link-access-removed",
        timestamp: new Date().toISOString(), payload: { entity_type: "member", entity_id: publicationOwner },
      }));
    }
    await expect(fresh.getByRole("region", { name: "Workspace not found" })).toBeVisible();
    await expect(fresh.getByText(savedParagraph(2), { exact: true })).toHaveCount(0);
    await expect(fresh.getByText(savedParagraph(3), { exact: true })).toHaveCount(0);
    await expect(fresh.locator("[contenteditable=true]")).toHaveCount(0);
    expect(reader.unexpected).toEqual([]);
  } finally {
    await recipient.close();
  }
});

test("a denied revision link never substitutes the newer body", async ({ page }) => {
  const reader = await installHistoryFixture(page, "en", { currentRevision: 3, workspaceScoped: true });
  reader.historyStatus = 403;
  await page.goto(`${noteURL}&revision=2`);
  await expect(page.getByText(/no longer available|access lost|revision.*unavailable|unavailable.*revision/i).first()).toBeVisible();
  await expect(page.getByText(savedParagraph(2), { exact: true })).not.toBeVisible();
  await expect(page.getByText(savedParagraph(3), { exact: true })).not.toBeVisible();
  await expect(page.locator("[contenteditable=true]:visible")).toHaveCount(0);
  expect(reader.historyRequests.some((read) => read.status === 403)).toBe(true);
  expect(reader.unexpected).toEqual([]);
});
