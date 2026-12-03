// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, waitFor, within } from "@/test/test-utils";
import { server } from "@/test/msw-server";

// Review of the skills frontend, on the update check of an imported skill.
//   L1   A 409 `upstream_check_superseded` (the skill changed while GitHub
//        was read) says so, offers Check again at once, and re-reads the
//        skill so the stored result on screen is the current one. A check
//        that fails while the person is on another skill still shows its
//        failure when they come back.
//   M5b  "Checked 5 minutes ago" changes every minute: it is not inside a
//        live region, or a screen reader re-reads it for as long as the
//        skill is open.
vi.mock("@/hooks/useWorkspaceAdmin", async () =>
  (await import("../import/__tests__/import-role-state")).workspaceAdminMock,
);

import { roleState } from "../import/__tests__/import-role-state";
import {
  INCIDENT_TRIAGE,
  SKILLS_URL,
  findRow,
  renderLibrary,
} from "./skills-library-harness";
import {
  BRAND_GUIDELINES,
  CHECK_BUTTONS,
  checkRefused,
  deferred,
  findOriginRegion,
  originButton,
  readableText,
  stubOriginLibrary,
  upstreamCheck,
  type CheckAnswer,
} from "./skill-origin-harness";

const NOW = new Date("2026-11-29T12:00:00Z");
function minutesAgo(minutes: number) {
  return new Date(NOW.getTime() - minutes * 60_000).toISOString();
}

const SUPERSEDED =
  "This skill changed while the check was running. Check again.";
const GENERIC = "Something went wrong. Please try again.";

beforeEach(() => {
  roleState.current = "admin";
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

function openBrandGuidelines() {
  renderLibrary({ search: "?skill=" + BRAND_GUIDELINES.slug, onImportFrom: vi.fn() });
  return userEvent.setup();
}

async function expectRegionToSay(text: string) {
  await waitFor(async () =>
    expect(readableText(await findOriginRegion())).toContain(text),
  );
}

/** Counts reads of the skill itself, on top of the origin stub. */
function countDetailReads() {
  const reads = { count: 0 };
  server.events.on("request:start", ({ request }) => {
    if (new URL(request.url).pathname === SKILLS_URL + "/" + BRAND_GUIDELINES.slug) {
      reads.count += 1;
    }
  });
  return reads;
}

afterEach(() => {
  server.events.removeAllListeners("request:start");
});

describe("Update check review: the skill changed while it was checked", () => {
  const SUPERSEDED_ANSWER = checkRefused(
    409,
    "upstream_check_superseded",
    "The skill changed while its source was being checked; check again",
  );

  it("says so in its own words, with Check again ready at once", async () => {
    stubOriginLibrary({ checks: [SUPERSEDED_ANSWER] });
    const user = openBrandGuidelines();

    await user.click(originButton(await findOriginRegion(), CHECK_BUTTONS.check));

    await expectRegionToSay(SUPERSEDED);
    const region = await findOriginRegion();
    expect(readableText(region)).not.toContain(GENERIC);
    expect(originButton(region, CHECK_BUTTONS.again)).toBeEnabled();
  });

  it("reads the skill again so the stored result shown is the current one", async () => {
    const observed = stubOriginLibrary({
      stored: upstreamCheck({ checked_at: minutesAgo(5) }),
      checks: [SUPERSEDED_ANSWER],
    });
    const reads = countDetailReads();
    const user = openBrandGuidelines();
    await expectRegionToSay("Up to date with the default branch.");
    const readsBefore = reads.count;

    await user.click(originButton(await findOriginRegion(), CHECK_BUTTONS.again));
    await waitFor(() => expect(observed.checkBodies).toHaveLength(1));

    await waitFor(() => expect(reads.count).toBeGreaterThan(readsBefore));
  });
});

describe("Update check review: a check that fails while another skill is open", () => {
  it("shows the failure when the person comes back to the skill", async () => {
    const answer = deferred<CheckAnswer>();
    stubOriginLibrary({
      others: [INCIDENT_TRIAGE],
      checks: [() => answer.promise],
    });
    const user = openBrandGuidelines();
    await user.click(originButton(await findOriginRegion(), CHECK_BUTTONS.check));
    await expectRegionToSay("Checking anthropics/skills on GitHub");

    await user.click(await findRow("workspace", INCIDENT_TRIAGE.name));
    await screen.findByRole("heading", { name: INCIDENT_TRIAGE.name });
    answer.resolve(
      checkRefused(504, "source_timeout", "GitHub did not answer in time"),
    );
    // Let the answer land while the other skill is open.
    await new Promise((settle) => setTimeout(settle, 100));
    await user.click(await findRow("workspace", BRAND_GUIDELINES.name));

    await expectRegionToSay("GitHub did not answer in time.");
    expect(
      originButton(await findOriginRegion(), CHECK_BUTTONS.again),
    ).toBeEnabled();
  });
});

function liveRegionAround(element: Element) {
  return element.closest(
    '[role="status"], [role="alert"], [role="log"], [aria-live]:not([aria-live="off"])',
  );
}

describe("Update check review: the relative time is not read out every minute", () => {
  it.each([
    ["an up-to-date result", upstreamCheck({ checked_at: minutesAgo(5) }), /Checked 5 minutes ago by Dana\./],
    [
      "an available update",
      upstreamCheck({
        result: "update_available",
        upstream: {
          commit: "7c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d",
          tree_sha: "0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b",
        },
        checked_at: minutesAgo(5),
      }),
      /Checked 5 minutes ago\./,
    ],
  ])("keeps the time of %s out of every live region", async (_case, stored, when) => {
    stubOriginLibrary({ stored });
    openBrandGuidelines();
    const region = await findOriginRegion();

    const relativeTime = await within(region).findByText(when);

    expect(liveRegionAround(relativeTime)).toBeNull();
  });
});
