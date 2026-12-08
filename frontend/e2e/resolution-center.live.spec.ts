// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// The live lane uses ephemeral personal credentials on request headers.
test.use({ trace: "off" });

test("browser and packaged clients share only their owner's watches", async ({
  browser,
  baseURL,
}) => {
  const fixture = process.env.BACKPLANE_E2E_RESOLUTION_FIXTURE;
  test.skip(
    !fixture,
    "Requires two synthetic users on an isolated local backend.",
  );
  const origin = new URL(baseURL!);
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(origin.hostname);
  const data = JSON.parse(readFileSync(fixture!, "utf8")) as {
    ownerKey: string;
    peerKey: string;
    ownerMentionId: string;
    peerMentionId: string;
    selection: string;
    webLabel: string;
    mcpLabel: string;
  };

  async function open(key: string, mention: string) {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 390, height: 844 },
      serviceWorkers: "block",
    });
    await context.route(origin.origin + "/api/**", (route) =>
      route.continue({
        headers: {
          ...route.request().headers(),
          authorization: "Bearer " + key,
        },
      }),
    );
    const page = await context.newPage();
    await page.goto(
      "/-/resolution-center?mention=" + encodeURIComponent(mention),
    );
    await expect(page.getByLabel("Ask to track")).toBeVisible();
    return page;
  }

  const owner = await open(data.ownerKey, data.ownerMentionId);
  const peer = await open(data.peerKey, data.peerMentionId);
  await expect(
    owner.getByRole("heading", { name: data.mcpLabel, exact: true }),
  ).toBeVisible();
  await owner.getByLabel("Ask to track").fill(data.selection);
  await owner.getByLabel("Private label").fill(data.webLabel);
  await owner.getByRole("button", { name: "Save privately" }).press("Enter");
  await expect(
    owner.getByRole("heading", { name: data.webLabel, exact: true }),
  ).toBeVisible();
  await peer
    .getByRole("button", { name: "Cancel", exact: true })
    .press("Enter");
  await expect(peer.getByText("No active watches.")).toBeVisible();
  await expect(peer.getByText(data.mcpLabel, { exact: true })).toHaveCount(0);
  await expect(peer.getByText(data.webLabel, { exact: true })).toHaveCount(0);
  expect(
    await owner.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await Promise.all([owner.context().close(), peer.context().close()]);
});
