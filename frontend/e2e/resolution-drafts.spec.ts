// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test, type Page } from "@playwright/test";
import en from "../src/i18n/locales/en.json" with { type: "json" };

const source = {
  workspace_id: "w",
  board_id: null,
  entity_id: "note",
  entity_type: "note",
};
const ask = "Which version should we use?";
async function fixture(page: Page, baseURL: string) {
  const state = {
    user: "owner",
    revision: "a".repeat(64),
    member: true,
    competingLabel: "",
    watch: {
      id: "watch",
      workspace: "lab",
      source,
      notification_id: "delivered",
      source_revision: "a".repeat(64),
      current_title: "Pilot",
      selection: ask,
      label: "Test release",
      annotation: "Earlier note",
      status: "active",
    },
    posts: [] as Array<Record<string, unknown>>,
    patches: [] as Array<Record<string, unknown>>,
  };
  await page.route(new URL(baseURL).origin + "/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    switch (path) {
      case "/api/me":
        return route.fulfill({
          json: { id: state.user, email: "test@example.test", name: "Test" },
        });
      case "/api/workspaces":
        return route.fulfill({
          json: state.member ? [{ id: "w", slug: "lab", name: "Lab" }] : [],
        });
      case "/api/me/watch-sources/delivered":
        return state.member && state.user === "owner"
          ? route.fulfill({
              json: {
                notification_id: "delivered",
                source_revision: state.revision,
                text: ask,
                current_title: "Pilot",
                workspace: "lab",
                source,
              },
            })
          : route.fulfill({ status: 404, json: { detail: "Missing" } });
      case "/api/me/watches":
        state.posts.push(route.request().postDataJSON());
        return route.fulfill({
          status: 503,
          json: { detail: "Transient failure" },
        });
      case "/api/me/watches/watch": {
        const body = route.request().postDataJSON();
        state.patches.push(body);
        if (state.competingLabel) state.watch.label = state.competingLabel;
        if (body.expected_label && body.expected_label !== state.watch.label)
          return route.fulfill({
            status: 409,
            json: { detail: "Watch changed" },
          });
        Object.assign(state.watch, body);
        return route.fulfill({ json: state.watch });
      }
      case "/api/me/resolution-center":
        return route.fulfill({
          json: {
            watches: {
              status: "complete",
              items:
                state.member && state.user === "owner" ? [state.watch] : [],
              total: 1,
            },
            approvals: { status: "complete", items: [] },
            questions: { status: "unsupported" },
          },
        });
      default:
        return route.fulfill({ json: {} });
    }
  });
  return state;
}

test("preserves the same private draft online, discards it on loss, and binds create retries", async ({
  page,
  baseURL,
}) => {
  const state = await fixture(page, baseURL!);
  await page.goto("/-/resolution-center?mention=delivered");
  const label = page.getByLabel("Private label");
  await page.getByLabel("Ask to track").fill(ask);
  await label.fill("First draft");
  await page.context().setOffline(true);
  await expect(label).toHaveCount(0);
  await page.context().setOffline(false);
  await expect(label).toHaveValue("First draft");
  const save = page.getByRole("button", { name: "Save privately" });
  await save.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await save.click();
  await expect.poll(() => state.posts.length).toBe(2);
  expect(state.posts[0]?.client_request_id).toMatch(/^[a-f0-9-]{36}$/);
  expect(state.posts[0]?.client_request_id).toBe(
    state.posts[1]?.client_request_id,
  );
  await label.fill("New draft");
  await save.click();
  await expect.poll(() => state.posts.length).toBe(3);
  expect(state.posts[2]?.client_request_id).not.toBe(
    state.posts[0]?.client_request_id,
  );
  state.member = false;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(label).toHaveCount(0);
  state.member = true;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(label).toHaveValue("");
});
test("editing a label preserves another client's annotation and protects overlapping edits", async ({
  page,
  baseURL,
}) => {
  const state = await fixture(page, baseURL!);
  await page.goto("/-/resolution-center");
  await page
    .getByRole("link", { name: en.resolution.tracking, exact: true })
    .click();
  await page.getByRole("button", { name: "Edit: Test release", exact: true }).click();
  const label = page.getByLabel("Private label");
  await label.fill("Browser label");
  state.watch.annotation = "New MCP note";
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Browser label" }),
  ).toBeVisible();
  expect(state.patches[0]).toEqual({
    label: "Browser label",
    expected_label: "Test release",
  });
  await expect(page.getByText("New MCP note", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit: Browser label", exact: true }).click();
  await label.fill("Competing label");
  await page.context().setOffline(true);
  await expect(label).toHaveCount(0);
  await page.context().setOffline(false);
  await expect(label).toHaveValue("Competing label");
  state.competingLabel = "Concurrent label";
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(state.watch.label).toBe("Concurrent label");
  await page.getByRole("button", { name: "Reload latest" }).click();
  await expect(label).toHaveValue("Concurrent label");
});
