// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import {
  act,
  renderWithProviders,
  screen,
  waitFor,
  within,
  userEvent,
} from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { ApprovalList } from "../ApprovalList";
import { INLINE_TOUCH_TARGET } from "@/features/dashboard/utils/link-styles";
import type { Approval } from "@/types/approval";

const SLUG = "test-workspace";
const BASE = "/api/workspaces/test-workspace/approvals";

const PENDING_APPROVAL: Approval = {
  id: "apr-1",
  agent_id: "agent-1",
  agent_name: "coder-bot",
  workspace_id: "ws-1",
  board_id: null,
  category: "deletion",
  action_description: "Delete 15 stale cards from backlog",
  action_payload: {},
  risk_score: 75,
  status: "pending",
  decided_by_id: null,
  decided_by_name: null,
  decided_at: null,
  decision_reason: null,
  expires_at: "2026-04-11T00:00:00Z",
  execution_id: null,
  created_at: "2026-04-10T08:00:00Z",
  updated_at: "2026-04-10T08:00:00Z",
};

const APPROVED_APPROVAL: Approval = {
  id: "apr-2",
  agent_id: "agent-2",
  agent_name: "review-bot",
  workspace_id: "ws-1",
  board_id: null,
  category: "bulk_change",
  action_description: "Update priority on 10 cards",
  action_payload: {},
  risk_score: 30,
  status: "approved",
  decided_by_id: "user-1",
  decided_by_name: "Alice Reviewer",
  decided_at: "2026-04-10T09:00:00Z",
  decision_reason: "Looks good",
  expires_at: "2026-04-11T00:00:00Z",
  execution_id: null,
  created_at: "2026-04-10T07:00:00Z",
  updated_at: "2026-04-10T09:00:00Z",
};

describe("ApprovalList", () => {
  it("renders approval table with pending and approved items", async () => {
    server.use(
      http.get(BASE, () =>
        HttpResponse.json([PENDING_APPROVAL, APPROVED_APPROVAL]),
      ),
    );

    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText("Delete 15 stale cards from backlog")).toBeInTheDocument();
    });

    expect(screen.getByText("Update priority on 10 cards")).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();
    expect(screen.getByText("Approved")).toBeInTheDocument();
  });

  it("renders risk indicators with correct labels", async () => {
    server.use(
      http.get(BASE, () =>
        HttpResponse.json([PENDING_APPROVAL, APPROVED_APPROVAL]),
      ),
    );

    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      // risk_score 75 -> High
      expect(screen.getByText(/High/)).toBeInTheDocument();
    });

    // risk_score 30 -> Low
    expect(screen.getByText(/Low/)).toBeInTheDocument();
  });

  it("shows Decide button only for pending approvals", async () => {
    server.use(
      http.get(BASE, () =>
        HttpResponse.json([PENDING_APPROVAL, APPROVED_APPROVAL]),
      ),
    );

    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText("Decide")).toBeInTheDocument();
    });

    // Only one Decide button (for pending approval)
    const buttons = screen.getAllByText("Decide");
    expect(buttons).toHaveLength(1);
  });

  it("shows a View button on decided approvals so they stay inspectable", async () => {
    server.use(
      http.get(BASE, () =>
        HttpResponse.json([PENDING_APPROVAL, APPROVED_APPROVAL]),
      ),
    );

    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText("Update priority on 10 cards")).toBeInTheDocument();
    });

    // The decided (approved) row exposes a View action, not Decide.
    expect(screen.getByText("View")).toBeInTheDocument();
    expect(screen.getAllByText("Decide")).toHaveLength(1);
  });

  it("opens the read-only decision view when View is clicked", async () => {
    server.use(http.get(BASE, () => HttpResponse.json([APPROVED_APPROVAL])));

    const user = userEvent.setup();
    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText("View")).toBeInTheDocument();
    });

    await user.click(screen.getByText("View"));

    await waitFor(() => {
      expect(screen.getByText("Approval details")).toBeInTheDocument();
    });

    // The decision summary surfaces the reviewer + reason; no action buttons.
    expect(screen.getByText(/Alice Reviewer/)).toBeInTheDocument();
    expect(screen.getByText("Looks good")).toBeInTheDocument();
    // The decision time keeps its seconds, as the base showed them.
    expect(screen.getByRole("dialog").querySelector("time")?.textContent).toMatch(/\d{1,2}:\d{2}:\d{2}/);
    expect(screen.queryByText("Approve")).toBeNull();
  });

  it("filters rows by the search query (description and agent)", async () => {
    server.use(
      http.get(BASE, () =>
        HttpResponse.json([PENDING_APPROVAL, APPROVED_APPROVAL]),
      ),
    );

    const user = userEvent.setup();
    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText("Delete 15 stale cards from backlog")).toBeInTheDocument();
    });

    await user.type(screen.getByPlaceholderText(/search approvals/i), "priority");

    await waitFor(() => {
      expect(screen.queryByText("Delete 15 stale cards from backlog")).toBeNull();
    });
    expect(screen.getByText("Update priority on 10 cards")).toBeInTheDocument();
  });

  it("clears the search query via the clear button", async () => {
    server.use(
      http.get(BASE, () =>
        HttpResponse.json([PENDING_APPROVAL, APPROVED_APPROVAL]),
      ),
    );

    const user = userEvent.setup();
    renderWithProviders(<ApprovalList slug={SLUG} />);

    const input = (await screen.findByPlaceholderText(
      /search approvals/i,
    )) as HTMLInputElement;
    await user.type(input, "priority");
    await user.click(screen.getByLabelText(/clear search/i));

    expect(input.value).toBe("");
    await waitFor(() => {
      expect(
        screen.getByText("Delete 15 stale cards from backlog"),
      ).toBeInTheDocument();
    });
  });

  it("debounces the search so filtering trails the keystrokes", async () => {
    server.use(
      http.get(BASE, () =>
        HttpResponse.json([PENDING_APPROVAL, APPROVED_APPROVAL]),
      ),
    );

    const user = userEvent.setup();
    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText("Delete 15 stale cards from backlog")).toBeInTheDocument();
    });

    const input = (await screen.findByPlaceholderText(
      /search approvals/i,
    )) as HTMLInputElement;
    await user.type(input, "priority");

    // The field itself is uncontrolled by the debounce — it must echo every
    // keystroke immediately even while the filtered list still shows the old
    // result.
    expect(input.value).toBe("priority");

    await waitFor(() => {
      expect(screen.queryByText("Delete 15 stale cards from backlog")).toBeNull();
    });
  });

  it("filters rows by status via the Status filter", async () => {
    server.use(
      http.get(BASE, () =>
        HttpResponse.json([PENDING_APPROVAL, APPROVED_APPROVAL]),
      ),
    );

    const user = userEvent.setup();
    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText("Delete 15 stale cards from backlog")).toBeInTheDocument();
    });

    // Open the Status filter pill and select "Approved" (exact, so it doesn't
    // also match "Auto-approved").
    await user.click(screen.getByRole("button", { name: /^Status/ }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Approved" }));

    expect(screen.queryByText("Delete 15 stale cards from backlog")).toBeNull();
    expect(screen.getByText("Update priority on 10 cards")).toBeInTheDocument();
  });

  it("shows a no-match state distinct from the empty state", async () => {
    server.use(
      http.get(BASE, () =>
        HttpResponse.json([PENDING_APPROVAL, APPROVED_APPROVAL]),
      ),
    );

    const user = userEvent.setup();
    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText("Delete 15 stale cards from backlog")).toBeInTheDocument();
    });

    await user.type(screen.getByPlaceholderText(/search approvals/i), "zzz-nothing");

    await waitFor(() => {
      expect(screen.getByText(/no approvals match/i)).toBeInTheDocument();
    });
    expect(screen.queryByText("Delete 15 stale cards from backlog")).toBeNull();
  });

  it("renders agent name from approval data", async () => {
    server.use(
      http.get(BASE, () =>
        HttpResponse.json([PENDING_APPROVAL]),
      ),
    );

    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText("coder-bot")).toBeInTheDocument();
    });
  });

  it("falls back to truncated agent_id when agent_name is null", async () => {
    const noNameApproval = { ...PENDING_APPROVAL, agent_name: null, agent_id: "abcdef12-3456-7890" };
    server.use(
      http.get(BASE, () => HttpResponse.json([noNameApproval])),
    );

    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText("abcdef12")).toBeInTheDocument();
    });
  });

  it("renders empty state when no approvals", async () => {
    server.use(
      http.get(BASE, () => HttpResponse.json([])),
    );

    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText("No approvals yet")).toBeInTheDocument();
    });
  });

  it("labels the facts on each row that would be ambiguous alone", async () => {
    server.use(
      http.get(BASE, () => HttpResponse.json([PENDING_APPROVAL])),
    );

    renderWithProviders(<ApprovalList slug={SLUG} />);

    const row = await findApprovalRow("Delete 15 stale cards from backlog");
    expect(within(row).getByText("Runner")).toBeInTheDocument();
    expect(within(row).getByText("coder-bot")).toBeInTheDocument();
    expect(within(row).getByText("Risk score")).toBeInTheDocument();
    expect(within(row).getByText("75")).toBeInTheDocument();
    expect(within(row).getByText("Deletion")).toBeInTheDocument();
    expect(within(row).getByText("Created")).toBeInTheDocument();
    // The short date reads in words; the exact moment stays available on hover and to screen readers.
    const time = within(row).getByText(/^Apr 10(, 2026)?$/).closest("time")!;
    expect(time).toHaveAttribute("dateTime", PENDING_APPROVAL.created_at);
    expect(time).toHaveAttribute("title", expect.stringMatching(/Apr 10, 2026/));
    expect(within(time).getByText(/Apr 10, 2026, /)).toHaveClass("sr-only");
  });

  it("keeps the title and marks the list busy before data loads", () => {
    server.use(
      http.get(BASE, async () => {
        await new Promise(() => {}); // never resolves
      }),
    );

    renderWithProviders(<ApprovalList slug={SLUG} />);

    expect(screen.getByRole("heading", { name: "Approvals" })).toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it("opens decide dialog when Decide button is clicked", async () => {
    server.use(
      http.get(BASE, () => HttpResponse.json([PENDING_APPROVAL])),
    );

    const user = userEvent.setup();
    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText("Decide")).toBeInTheDocument();
    });

    await user.click(screen.getByText("Decide"));

    await waitFor(() => {
      expect(screen.getByText("Decide on approval")).toBeInTheDocument();
    });

    // Description appears in both table and dialog
    expect(screen.getAllByText("Delete 15 stale cards from backlog")).toHaveLength(2);
    expect(screen.getByText("Approve")).toBeInTheDocument();
    expect(screen.getByText("Reject")).toBeInTheDocument();
  });

  it("surfaces the terminal-reject warning in the decide dialog", async () => {
    server.use(http.get(BASE, () => HttpResponse.json([PENDING_APPROVAL])));

    const user = userEvent.setup();
    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText("Decide")).toBeInTheDocument();
    });

    await user.click(screen.getByText("Decide"));

    await waitFor(() => {
      expect(screen.getByText("Reject")).toBeInTheDocument();
    });

    // The Reject button is the tip's own trigger (no wrapper control, ENCARGO
    // 29.2): it keeps its click for the decision, and the warning reads inside
    // the tip on hover or focus.
    const rejectButton = screen.getByRole("button", { name: "Reject" });
    expect(rejectButton.closest("[role='button']:not(button)")).toBeNull();
    await user.hover(rejectButton);

    const tip = await screen.findByRole("tooltip");
    const callouts = within(tip).getByTestId("rt-callouts");
    // Terminal-reject callout uses the warn variant.
    expect(callouts.querySelector("[data-variant='warn']")).not.toBeNull();
    expect(callouts).toHaveTextContent(/does not undo/i);
  });

  it("shows category tooltip with risk-score rows on click", async () => {
    server.use(http.get(BASE, () => HttpResponse.json([PENDING_APPROVAL])));

    const user = userEvent.setup();
    renderWithProviders(<ApprovalList slug={SLUG} />);

    // Wait for the row so we can query the category cell by text.
    await waitFor(() => {
      expect(screen.getByText("Delete 15 stale cards from backlog")).toBeInTheDocument();
    });

    await user.click(screen.getByText("Deletion"));

    await waitFor(() => {
      expect(screen.getByTestId("rt-backdrop")).toBeInTheDocument();
    });

    // Row table surfaces the category-specific scoring breakdown.
    const rows = screen.getByTestId("rt-rows");
    expect(rows).toHaveTextContent("Base score");
    expect(rows).toHaveTextContent("60");
  });

  it("exposes the risk-score heuristic tooltip", async () => {
    server.use(http.get(BASE, () => HttpResponse.json([PENDING_APPROVAL])));

    const user = userEvent.setup();
    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText(/High/)).toBeInTheDocument();
    });

    // The numeric score appears alongside the (High) qualifier in a single
    // span — click that span to open the risk-score tooltip.
    await user.click(screen.getByText(/High/).closest("span")!);

    await waitFor(() => {
      expect(screen.getByTestId("rt-backdrop")).toBeInTheDocument();
    });

    const callouts = screen.getByTestId("rt-callouts");
    // The "honest remark" callout grounds the score as a heuristic.
    expect(callouts).toHaveTextContent(/heuristic/i);
    expect(callouts).toHaveTextContent(/risk\.py/);
  });

  it("exposes the 24h expiry note on the created column", async () => {
    server.use(http.get(BASE, () => HttpResponse.json([PENDING_APPROVAL])));

    const user = userEvent.setup();
    renderWithProviders(<ApprovalList slug={SLUG} />);

    await waitFor(() => {
      expect(screen.getByText("Delete 15 stale cards from backlog")).toBeInTheDocument();
    });

    // created_at reads as the product's short date ("Apr 10", year added when not this year).
    const createdCell = screen.getByText(/^Apr 10(, 2026)?$/);
    await user.click(createdCell);

    await waitFor(() => {
      expect(screen.getByTestId("rt-backdrop")).toBeInTheDocument();
    });

    expect(screen.getByRole("dialog")).toHaveTextContent(/24 hours/);
  });
});

async function findApprovalRow(description: string) {
  await screen.findByText(description);
  const row = screen
    .getAllByRole("listitem")
    .find((candidate) => within(candidate).queryByText(description));
  expect(row, `no row shows "${description}"`).toBeDefined();
  return row!;
}

function pendingOnly(approvals: Approval[]) {
  return http.get(BASE, ({ request }) => {
    const status = new URL(request.url).searchParams.get("status");
    return HttpResponse.json(
      status ? approvals.filter((approval) => approval.status === status) : approvals,
    );
  });
}

describe("ApprovalList head and rows", () => {
  it("states how many approvals await a decision, from the same query the rail badge reads", async () => {
    server.use(pendingOnly([PENDING_APPROVAL, APPROVED_APPROVAL]));

    renderWithProviders(<ApprovalList slug={SLUG} />);

    const sentence = await screen.findByRole("navigation", { name: "Approvals status" });
    expect(sentence).toHaveTextContent("1 approval awaiting a decision");
  });

  it("filters the list to exactly the pending approvals the sentence counts", async () => {
    server.use(pendingOnly([PENDING_APPROVAL, APPROVED_APPROVAL]));

    const user = userEvent.setup();
    renderWithProviders(<ApprovalList slug={SLUG} />);

    await screen.findByText("Update priority on 10 cards");
    await user.type(screen.getByPlaceholderText(/search approvals/i), "priority");
    await user.click(
      await screen.findByRole("button", { name: /1 approval awaiting a decision/ }),
    );

    await waitFor(() => {
      expect(screen.queryByText("Update priority on 10 cards")).toBeNull();
    });
    expect(screen.getByText("Delete 15 stale cards from backlog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Status/ })).toHaveTextContent("1");
  });

  it("never states a false exact figure above the backend's 50-row cap", async () => {
    const fiftyPending = Array.from({ length: 50 }, (_, index) => ({
      ...PENDING_APPROVAL,
      id: `apr-cap-${index}`,
      action_description: `Capped request ${index}`,
    }));
    server.use(pendingOnly(fiftyPending));

    renderWithProviders(<ApprovalList slug={SLUG} />);

    const sentence = await screen.findByRole("navigation", { name: "Approvals status" });
    expect(sentence).toHaveTextContent("50+ approvals awaiting a decision");
  });

  it("never reads as calm while the pending figure is still loading", async () => {
    server.use(
      http.get(BASE, async ({ request }) => {
        if (new URL(request.url).searchParams.get("status") === "pending") {
          await new Promise(() => {});
        }
        return HttpResponse.json([PENDING_APPROVAL]);
      }),
    );

    renderWithProviders(<ApprovalList slug={SLUG} />);

    await screen.findByText("Delete 15 stale cards from backlog");
    expect(screen.queryByText("No approval is awaiting a decision.")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Approvals status" })).toBeNull();
  });

  it("says the pending figure could not be checked when its request failed, with a retry", async () => {
    let pendingCalls = 0;
    server.use(
      http.get(BASE, ({ request }) => {
        if (new URL(request.url).searchParams.get("status") === "pending") {
          pendingCalls += 1;
          return HttpResponse.json({ detail: "boom" }, { status: 500 });
        }
        return HttpResponse.json([PENDING_APPROVAL]);
      }),
    );

    const user = userEvent.setup();
    renderWithProviders(<ApprovalList slug={SLUG} />);

    expect(await screen.findByText("Could not check pending approvals.")).toBeInTheDocument();
    expect(screen.queryByText("No approval is awaiting a decision.")).toBeNull();
    const callsBeforeRetry = pendingCalls;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(pendingCalls).toBeGreaterThan(callsBeforeRetry));
  });

  it("stays quiet when nothing awaits a decision", async () => {
    server.use(pendingOnly([APPROVED_APPROVAL]));

    renderWithProviders(<ApprovalList slug={SLUG} />);

    expect(await screen.findByText("No approval is awaiting a decision.")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Approvals status" })).toBeNull();
  });

  it("lists what awaits a decision before what was already decided", async () => {
    const newerDecided = { ...APPROVED_APPROVAL, created_at: "2026-04-10T09:30:00Z" };
    server.use(http.get(BASE, () => HttpResponse.json([newerDecided, PENDING_APPROVAL])));

    renderWithProviders(<ApprovalList slug={SLUG} />);

    await screen.findByText("Delete 15 stale cards from backlog");
    const list = screen.getByRole("list", { name: "Approval requests" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Delete 15 stale cards from backlog");
    expect(rows[1]).toHaveTextContent("Update priority on 10 cards");
  });

  it("shows each status as a lamp and its word, coloring only what waits", async () => {
    server.use(http.get(BASE, () => HttpResponse.json([PENDING_APPROVAL, APPROVED_APPROVAL])));

    renderWithProviders(<ApprovalList slug={SLUG} />);

    const pendingRow = await findApprovalRow("Delete 15 stale cards from backlog");
    const approvedRow = await findApprovalRow("Update priority on 10 cards");
    expect(pendingRow.querySelector('[data-status="waiting"]')).toHaveTextContent("Pending");
    expect(approvedRow.querySelector('[data-status="done"]')).toHaveTextContent("Approved");
  });

  it("names each row action after the request it acts on", async () => {
    server.use(http.get(BASE, () => HttpResponse.json([PENDING_APPROVAL, APPROVED_APPROVAL])));

    renderWithProviders(<ApprovalList slug={SLUG} />);

    expect(
      await screen.findByRole("button", { name: "Decide: Delete 15 stale cards from backlog" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "View: Update priority on 10 cards" }),
    ).toBeInTheDocument();
  });

  // ENCARGO 29.2 (as corrected) and 29.5: each fact opens a detail panel, so the words
  // themselves are the one control, a button named by them that says it opens a dialog,
  // with nothing interactive inside. Its help shows on hover and on focus. Under touch
  // each fact in the line of facts gets a 24px hit area from inline padding, which does
  // not move the line, and wrapped lines sit far enough apart that neighbouring hit areas
  // never overlap.
  it.each([
    ["category", /^Deletion$/, /delete a card, note, or resource/],
    ["risk score", /Risk score/, /category-weighted heuristic/],
    ["created", /^Created/, /expire 24 hours after creation/],
  ])("opens the %s help on hover and on focus, from a 24px inline touch area", async (_name, words, help) => {
    server.use(http.get(BASE, () => HttpResponse.json([PENDING_APPROVAL])));
    const user = userEvent.setup();
    renderWithProviders(<ApprovalList slug={SLUG} />);

    const row = await findApprovalRow("Delete 15 stale cards from backlog");
    const trigger = within(row)
      .getAllByText(words)
      .map((element) => element.closest<HTMLElement>('[tabindex="0"]'))
      .find(Boolean)!;
    expect(trigger).toBeTruthy();
    expect(within(row).getByRole("button", { name: words })).toBe(trigger);
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger.parentElement!.closest("button, [role='button']")).toBeNull();
    expect(trigger.querySelector("a[href], button, input, select, textarea, [tabindex]")).toBeNull();
    const touchArea = trigger.querySelector<HTMLElement>(`span[class~='${INLINE_TOUCH_TARGET}']`);
    expect(touchArea).not.toBeNull();
    expect(touchArea!.textContent).toMatch(words);
    expect(trigger.parentElement!.className).not.toContain("min-h-[44px]");
    expect(trigger.closest("[class~='pointer-coarse:gap-y-[8px]']")).not.toBeNull();

    await user.hover(trigger);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(help);
    await user.unhover(trigger);
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());

    act(() => trigger.focus());
    expect(await screen.findByRole("tooltip")).toHaveTextContent(help);
    expect(trigger.getAttribute("aria-describedby")).toBe(screen.getByRole("tooltip").id);
  });
});
