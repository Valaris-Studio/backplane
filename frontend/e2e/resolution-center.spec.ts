// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, test, type Page } from "@playwright/test";
import en from "../src/i18n/locales/en.json" with { type: "json" };
import es from "../src/i18n/locales/es.json" with { type: "json" };
import pt from "../src/i18n/locales/pt-BR.json" with { type: "json" };

const ask = "Choose one version for each firewall.";
const privateLabel = "Check the two pilot versions";
const noteId = "00000000-0000-4000-8000-000000000055";
const source = {
  entity_id: noteId,
  entity_type: "note",
  board_id: null,
  workspace_id: "w",
};
const checked = "2026-12-08T12:00:00Z";

test("two people read the same ask and only the tracker sees the private entry", async ({
  browser,
  baseURL,
}) => {
  const owner = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  const peer = await browser.newPage();
  const watched = new Map<string, Record<string, unknown>>();
  const readWrites: string[] = [];
  let ownerHasAccess = true;
  let ownerIdentity = "owner";
  let revision = "a".repeat(64);
  const setup = async (page: Page, user: string) => {
    await page.route(new URL(baseURL!).origin + "/api/**", async (route) => {
      const actor = user === "owner" ? ownerIdentity : user;
      const url = new URL(route.request().url());
      const path = url.pathname.slice(4);
      const delivery =
        user === "owner"
          ? "00000000-0000-4000-8000-000000000011"
          : "00000000-0000-4000-8000-000000000012";
      if (path === "/me")
        return route.fulfill({
          json: { id: actor, name: actor, email: actor + "@example.test" },
        });
      if (path === "/auth/setup-status")
        return route.fulfill({ json: { needs_setup: false } });
      if (path === "/auth/modes")
        return route.fulfill({
          json: { oidc_enabled: false, password_enabled: false },
        });
      if (path === "/workspaces")
        return route.fulfill({
          json:
            actor === "owner" && !ownerHasAccess
              ? []
              : [{ slug: "lab", id: "w", name: "Lab" }],
        });
      if (path === "/me/watch-sources/" + delivery)
        return route.fulfill({
          json: {
            notification_id: delivery,
            workspace: "lab",
            source,
            source_revision: revision,
            current_title: "Lab note",
            text: ask,
          },
        });
      if (path === "/me/watches" && route.request().method() === "POST") {
        const watch = {
          id: "watch",
          workspace: "lab",
          source,
          current_title: "Lab note",
          needs_review: false,
          status: "active",
          ...route.request().postDataJSON(),
        };
        watched.set(actor, watch);
        return route.fulfill({ json: watch });
      }
      if (
        path === "/me/watches/watch" &&
        route.request().method() === "PATCH"
      ) {
        const updated = {
          ...watched.get(actor),
          ...route.request().postDataJSON(),
        };
        watched.set(actor, updated);
        return route.fulfill({ json: updated });
      }
      if (
        path === "/me/watches/watch" &&
        route.request().method() === "DELETE"
      ) {
        watched.delete(actor);
        return route.fulfill({ status: 204 });
      }
      if (path === "/me/resolution-center") {
        const watch = watched.get(actor);
        const items =
          watch && watch.status === url.searchParams.get("status")
            ? [watch]
            : [];
        return route.fulfill({
          json: {
            checked_at: checked,
            watches: { items, total: items.length, status: "complete" },
            approvals: { status: "complete", items: [] },
            questions: { status: "unsupported" },
          },
        });
      }
      if (path.includes("/read") && route.request().method() !== "GET")
        readWrites.push(path);
      return route.fulfill({ json: [] });
    });
    const id =
      user === "owner"
        ? "00000000-0000-4000-8000-000000000011"
        : "00000000-0000-4000-8000-000000000012";
    await page.goto("/-/resolution-center?mention=" + id);
    await expect(page.getByText(ask, { exact: true })).toBeVisible();
  };
  await setup(owner, "owner");
  await setup(peer, "peer");
  await owner.getByLabel("Ask to track").fill(ask);
  revision = "b".repeat(64);
  await owner.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(
    owner.getByText(
      "The source changed. Review it before using this selection.",
    ),
  ).toBeVisible();
  await expect(owner.getByLabel("Ask to track")).toHaveValue("");
  await owner.getByLabel("Ask to track").fill(ask);
  await owner.getByLabel("Private label").fill(privateLabel);
  await owner.getByRole("button", { name: "Save privately" }).press("Enter");
  await expect(
    owner.getByRole("heading", { name: privateLabel }),
  ).toBeVisible();
  await peer.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(peer.getByText("No active watches")).toBeVisible();
  await expect(peer.getByText(privateLabel)).toHaveCount(0);
  await owner.getByRole("button", { name: `Delete: ${privateLabel}`, exact: true }).click();
  await owner
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel" })
    .press("Enter");
  await expect(
    owner.getByRole("heading", { name: privateLabel }),
  ).toBeVisible();
  await owner.getByRole("button", { name: "Close watch" }).press("Enter");
  await expect(owner.getByText("No active watches")).toBeVisible();
  await owner
    .getByRole("button", { name: "Closed", exact: true })
    .press("Enter");
  await owner.getByRole("button", { name: "Reopen watch" }).press("Enter");
  await owner
    .getByRole("button", { name: "Active", exact: true })
    .press("Enter");
  await expect(
    owner.getByRole("heading", { name: privateLabel }),
  ).toBeVisible();

  // Membership refresh can finish ahead of a still-authorized older center
  // response. The source metadata must disappear as soon as loss is known.
  ownerHasAccess = false;
  await owner.getByRole("button", { name: "Refresh" }).press("Enter");
  await expect(owner.getByText(privateLabel)).toHaveCount(0);
  ownerHasAccess = true;
  await owner.getByRole("button", { name: "Refresh" }).press("Enter");
  await expect(
    owner.getByRole("heading", { name: privateLabel }),
  ).toBeVisible();
  await owner.context().setOffline(true);
  await expect(owner.getByText(privateLabel)).toHaveCount(0);
  ownerIdentity = "peer";
  await owner.context().setOffline(false);
  await owner
    .getByRole("link", { name: en.resolution.tracking, exact: true })
    .click();
  await expect(owner.getByText("No active watches")).toBeVisible();
  await expect(owner.getByText(privateLabel)).toHaveCount(0);
  expect(readWrites).toEqual([]);
  expect(
    await owner.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await Promise.all([owner.close(), peer.close()]);
});

for (const variant of [
  {
    locale: "en",
    title: "Resolution center",
    next: "Next page",
    first: "First page",
    width: 1280,
  },
  {
    locale: "es",
    title: "Centro de resolución",
    next: "Página siguiente",
    first: "Primera página",
    width: 390,
  },
  {
    locale: "pt-BR",
    title: "Central de resolução",
    next: "Próxima página",
    first: "Primeira página",
    width: 390,
  },
]) {
  test(`localized private center recovers an unavailable continuation (${variant.locale})`, async ({
    page,
    baseURL,
  }, info) => {
    await page.setViewportSize({ width: variant.width, height: 844 });
    await page.addInitScript(
      (lang) => localStorage.setItem("i18n-lang", lang),
      variant.locale,
    );
    const approval = {
      workspace: "lab",
      approval_id: "00000000-0000-4000-8000-000000000066",
      category: "deployment",
      description: "Deploy the synthetic pilot",
    };
    await page.route(new URL(baseURL!).origin + "/api/**", (route) => {
      const url = new URL(route.request().url());
      switch (url.pathname) {
        case "/api/me":
          return route.fulfill({
            json: { id: "owner", name: "Pilot", email: "pilot@example.test" },
          });
        case "/api/workspaces":
          return route.fulfill({
            json: [{ id: "w", slug: "lab", name: "Lab" }],
          });
        case "/api/me/resolution-center":
          if (url.searchParams.has("cursor"))
            return route.fulfill({
              json: {
                checked_at: checked,
                approvals: { status: "unavailable" },
                questions: { status: "unsupported" },
              },
            });
          return route.fulfill({
            json: {
              checked_at: checked,
              approvals: {
                status: "truncated",
                items: [approval],
                next_cursor: "second",
              },
              watches: { status: "complete", total: 0, items: [] },
              questions: { status: "unsupported" },
            },
          });
        case "/api/auth/setup-status":
          return route.fulfill({ json: { needs_setup: false } });
        case "/api/auth/modes":
          return route.fulfill({
            json: { password_enabled: false, oidc_enabled: false },
          });
        default:
          return route.fulfill({ json: [] });
      }
    });
    await page.goto("/-/resolution-center");
    await expect(
      page.getByRole("heading", { name: variant.title, exact: true }),
    ).toBeVisible();
    const copy = { en, es, "pt-BR": pt }[
      variant.locale as "en" | "es" | "pt-BR"
    ];
    await page
      .getByRole("link", { name: copy.resolution.approvals, exact: true })
      .click();
    const link = page.getByRole("link", { name: approval.description });
    await expect(link).toHaveAttribute(
      "href",
      `/lab/approvals?approval=${approval.approval_id}`,
    );
    await page.screenshot({
      path: info.outputPath("center-" + variant.locale + ".png"),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
    await page.getByRole("button", { name: variant.next }).press("Enter");
    await expect(link).toHaveCount(0);
    await page.getByRole("button", { name: variant.first }).press("Enter");
    await expect(link).toBeVisible();
  });
}
