// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n/config";
import { approvalKeys, meKeys, resolutionKeys } from "@/lib/query-keys";
import { http, HttpResponse, server } from "@/test/msw-server";
import { act, createTestQueryClient, renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import { AwaitingMyAnswer } from "../AwaitingMyAnswer";

const me = {
  id: "ana",
  email: "ana@example.test",
  name: "Ana",
  avatar_url: null,
  decision_requests_available: true,
};

const pilotDecision = {
  id: "q-pilot",
  workspace: "acme",
  board_id: "board-delivery",
  source_scope: "board",
  board_frozen: false,
  source_id: "card-pilot",
  source_type: "card",
  source_title: "Payments pilot scope",
  sent_at: "2026-12-10T09:00:00Z",
  sender_id: "marta",
  responder_id: "ana",
  sender_name: "Marta",
  responder_name: "Ana",
  question: "Launch with transfers only, or wait for cards? Waiting moves the date by two weeks.",
};

const guideDecision = {
  ...pilotDecision,
  id: "q-guide",
  board_id: null,
  source_scope: "workspace",
  source_id: "note-guide",
  source_type: "note",
  source_title: "Install guide",
  sent_at: "2026-12-08T09:00:00Z",
  sender_id: "ivan",
  sender_name: "Ivan",
  question: "Do we publish it with the Windows section marked as preliminary?",
};

const deployApproval = {
  kind: "approval",
  status: "pending",
  approval_id: "approval-deploy",
  created_at: "2026-12-11T08:00:00Z",
  workspace: "acme",
  category: "deployment",
  description: "<p>Deploy the staging environment</p>",
};

// The same approval as the workspace list returns it: the list the rail's ApprovalBadge counts.
function asWorkspaceApproval(approval: typeof deployApproval, index = 0) {
  return {
    id: index ? `${approval.approval_id}-${index}` : approval.approval_id,
    agent_id: "agent-deploy",
    agent_name: "deploy-bot",
    workspace_id: "ws-acme",
    board_id: "board-delivery",
    category: approval.category,
    action_description: approval.description,
    action_payload: {},
    risk_score: 2,
    status: "pending",
    decided_by_id: null,
    decided_by_name: null,
    decided_at: null,
    decision_reason: null,
    expires_at: "2026-12-12T08:00:00Z",
    execution_id: null,
    created_at: approval.created_at,
    updated_at: approval.created_at,
  };
}

interface Fixture {
  workspaces?: { id: string; slug: string; name: string }[];
  workspacesStatus?: number;
  questions?: unknown[];
  questionCount?: number;
  approvals?: (typeof deployApproval)[];
  approvalsTruncated?: boolean;
  workspaceApprovals?: unknown[];
  profile?: Record<string, unknown>;
  centerStatus?: number;
}

const centerReads: URL[] = [];
const countReads: URL[] = [];
const workspaceApprovalReads: URL[] = [];

function serve({
  workspaces = [{ id: "ws-acme", slug: "acme", name: "Acme Platform" }],
  workspacesStatus = 200,
  questions = [pilotDecision, guideDecision],
  questionCount = questions.length,
  approvals = [deployApproval],
  approvalsTruncated = false,
  workspaceApprovals = approvals.map((approval) => asWorkspaceApproval(approval)),
  profile = me,
  centerStatus = 200,
}: Fixture = {}) {
  server.use(
    http.get("/api/me", () => HttpResponse.json(profile)),
    http.get("/api/workspaces", () =>
      workspacesStatus === 200
        ? HttpResponse.json(workspaces)
        : HttpResponse.json({ detail: "boom" }, { status: workspacesStatus }),
    ),
    http.get("/api/workspaces/acme/approvals", ({ request }) => {
      const url = new URL(request.url);
      workspaceApprovalReads.push(url);
      return HttpResponse.json(workspaceApprovals);
    }),
    http.get("/api/workspaces/acme/boards", () =>
      HttpResponse.json([{ id: "board-delivery", slug: "delivery", name: "Delivery" }]),
    ),
    http.get("/api/me/resolution-center/question-count", ({ request }) => {
      const url = new URL(request.url);
      countReads.push(url);
      return HttpResponse.json({ count: questionCount, workspace: url.searchParams.get("workspace") ?? undefined });
    }),
    http.get("/api/me/resolution-center", ({ request }) => {
      const url = new URL(request.url);
      centerReads.push(url);
      if (centerStatus !== 200) return HttpResponse.json({ detail: "boom" }, { status: centerStatus });
      const section = url.searchParams.get("section");
      if (section === "questions")
        return HttpResponse.json({
          checked_at: "2026-12-11T10:00:00Z",
          questions: { status: "complete", items: questions, total: questionCount },
        });
      return HttpResponse.json({
        checked_at: "2026-12-11T10:00:00Z",
        approvals: approvalsTruncated
          ? { status: "truncated", items: approvals, next_cursor: "more" }
          : { status: "complete", items: approvals },
      });
    }),
  );
}

beforeEach(async () => {
  centerReads.length = 0;
  countReads.length = 0;
  workspaceApprovalReads.length = 0;
  await i18n.changeLanguage("en");
});

afterEach(async () => {
  await i18n.changeLanguage("en");
});

function section() {
  return screen.getByRole("region", { name: "To answer" });
}

describe("AwaitingMyAnswer after a private read loses access", () => {
  it.each([
    {
      read: "current user",
      path: "/api/me",
      key: meKeys.me(),
      status: 403,
    },
    {
      read: "questions",
      path: "/api/me/resolution-center",
      key: resolutionKeys.center(me.id, "", "active", "questions"),
      status: 403,
    },
    {
      read: "approvals",
      path: "/api/me/resolution-center",
      key: resolutionKeys.center(me.id, "", "active", "approvals"),
      status: 404,
    },
    {
      read: "question count",
      path: "/api/me/resolution-center/question-count",
      key: resolutionKeys.count(me.id),
      status: 403,
    },
    {
      read: "workspace approvals",
      path: "/api/workspaces/acme/approvals",
      key: approvalKeys.list("acme", "pending"),
      status: 404,
      workspace: "acme",
    },
  ])("hides the previous feed and figure until $read succeeds again", async ({ path, key, status, workspace }) => {
    serve();
    const queryClient = createTestQueryClient();
    renderWithProviders(<AwaitingMyAnswer workspace={workspace} />, { queryClient });
    await screen.findByText(pilotDecision.question);
    expect(within(section()).getByText("3")).toBeInTheDocument();

    // Only this read loses authorization. Inventory and the other reads stay valid.
    for (const failure of [status, 500]) {
      server.use(http.get(path, () => HttpResponse.json({ detail: "unavailable" }, { status: failure })));
      await act(() => queryClient.refetchQueries({ queryKey: key, exact: true }));
      await screen.findByRole("alert");
      expect(screen.queryByText(pilotDecision.question)).not.toBeInTheDocument();
      expect(screen.queryByText("Deploy the staging environment")).not.toBeInTheDocument();
      expect(within(section()).queryByText("3")).not.toBeInTheDocument();
    }

    serve();
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(pilotDecision.question)).toBeInTheDocument();
  });
});

describe("AwaitingMyAnswer inside a workspace", () => {
  it("lists each pending decision with its source as the title, the question as prose, who asked, where and when", async () => {
    serve();
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    const title = await screen.findByRole("link", { name: "Payments pilot scope" });
    expect(title).toHaveAttribute(
      "href",
      "/-/resolution-center?workspace=acme&board=board-delivery&question=q-pilot&scope=acme",
    );
    const item = title.closest("li")!;
    // Comp 04's side prose: 15.5px on a 23px line in the secondary ink, three lines at most,
    // so more items fit and the sessions below stay on the first screen.
    const excerpt = within(item).getByText(pilotDecision.question);
    expect(excerpt.className).toContain("font-prose");
    expect(excerpt.className).toContain("text-[15.5px]/[23px]");
    expect(excerpt.className).toContain("text-ink-2");
    expect(excerpt.className).toContain("line-clamp-3");
    expect(excerpt.className).not.toContain("text-prose");
    // Accessibility review F14: the whole item is the title's target, not only its 21px line,
    // and the time stays above that overlay so its exact moment still shows on hover.
    expect(title.className).toContain("after:absolute");
    expect(title.className).toContain("after:inset-0");
    expect(item.className).toMatch(/(^|\s)relative(\s|$)/);
    expect(item.querySelector("time")!.className).toContain("z-[1]");
    expect(within(section()).getByRole("link", { name: "Open resolution center" }).className).toContain(
      "pointer-coarse:min-h-[44px]",
    );
    expect(within(item).getByText("Waiting for your decision")).toBeInTheDocument();
    expect(item.querySelector('[data-status="waiting"]')).not.toBeNull();
    expect(within(item).getByText("Marta")).toBeInTheDocument();
    expect(await within(item).findByText("Delivery")).toBeInTheDocument();
    expect(within(item).getByText((_, node) => node?.tagName === "TIME")).toHaveAttribute(
      "datetime",
      pilotDecision.sent_at,
    );
  });

  it("links a workspace note decision to where it is answered without inventing a board", async () => {
    serve();
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    expect(await screen.findByRole("link", { name: "Install guide" })).toHaveAttribute(
      "href",
      "/-/resolution-center?workspace=acme&source_scope=workspace&question=q-guide&scope=acme",
    );
  });

  it("lists the workspace's pending approvals, the list the rail's badge counts, with who asked and where", async () => {
    serve();
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    const approval = await screen.findByRole("link", { name: "Deploy the staging environment" });
    expect(approval).toHaveAttribute("href", "/acme/approvals?approval=approval-deploy");
    const item = approval.closest("li")!;
    expect(within(item).getByText("Approval pending")).toBeInTheDocument();
    expect(within(item).getByText("Deployment")).toBeInTheDocument();
    expect(within(item).getByText("deploy-bot")).toBeInTheDocument();
    expect(await within(item).findByText("Delivery")).toBeInTheDocument();
  });

  it("counts approvals from the badge's list when the Centro's page disagrees, so the panel shows one figure", async () => {
    serve({
      approvals: [deployApproval],
      workspaceApprovals: [0, 1, 2].map((index) => asWorkspaceApproval(deployApproval, index)),
    });
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    await waitFor(() => expect(within(section()).getByText("5")).toBeInTheDocument());
    expect(within(section()).getByText("2 decisions, 3 approvals")).toBeInTheDocument();
  });

  it("orders decisions and approvals newest first", async () => {
    serve();
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    await screen.findByRole("link", { name: "Payments pilot scope" });
    const titles = within(section())
      .getAllByRole("listitem")
      .map((item) => within(item).getAllByRole("link")[0]!.textContent);
    expect(titles).toEqual(["Deploy the staging environment", "Payments pilot scope", "Install guide"]);
  });

  it("reads only this workspace, from the same sources its badges read", async () => {
    serve();
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    await screen.findByRole("link", { name: "Payments pilot scope" });
    await waitFor(() => expect(countReads.length).toBeGreaterThan(0));
    expect(countReads.every((url) => url.searchParams.get("workspace") === "acme")).toBe(true);
    expect(centerReads.map((url) => url.searchParams.get("section"))).not.toContain("approvals");
    for (const url of centerReads) {
      expect(url.searchParams.get("workspace")).toBe("acme");
      expect(url.searchParams.get("status")).toBe("active");
    }
    expect(workspaceApprovalReads.length).toBeGreaterThan(0);
    for (const url of workspaceApprovalReads) expect(url.searchParams.get("status")).toBe("pending");
  });

  it("counts the decision badge's figure plus the approvals in its heading and links to the Centro for this workspace", async () => {
    serve({ questionCount: 4 });
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    await screen.findByRole("link", { name: "Payments pilot scope" });
    await waitFor(() => expect(within(section()).getByText("5")).toBeInTheDocument());
    expect(within(section()).getByRole("link", { name: "Open resolution center" })).toHaveAttribute(
      "href",
      "/-/resolution-center?scope=acme",
    );
  });

  it("says the breakdown in words beside the total when both kinds wait, so it reconciles with the badges", async () => {
    serve({ questionCount: 4 });
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    await waitFor(() => expect(within(section()).getByText("5")).toBeInTheDocument());
    expect(within(section()).getByText("4 decisions, 1 approval")).toBeInTheDocument();
    // Right after the figure it explains, not off with the actions.
    expect(within(section()).getByText("5").nextElementSibling).toHaveTextContent(/^4 decisions, 1 approval$/);
  });

  it("says no breakdown when only one kind waits", async () => {
    serve({ approvals: [] });
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    await waitFor(() => expect(within(section()).getByText("2")).toBeInTheDocument());
    expect(within(section()).queryByText(/decisions,/)).not.toBeInTheDocument();
  });

  it("writes the breakdown with each language's plural forms", async () => {
    await i18n.changeLanguage("es");
    serve({ questionCount: 1, questions: [pilotDecision] });
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    expect(await screen.findByText("1 decisión, 1 aprobación")).toBeInTheDocument();
  });

  it("gives item titles room to wrap onto a second line", async () => {
    serve();
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    expect((await screen.findByRole("link", { name: "Payments pilot scope" })).className).toContain("leading-[21px]");
  });

  it("marks the figure as open-ended when the approvals list is full, as the badge does", async () => {
    serve({ workspaceApprovals: Array.from({ length: 50 }, (_, index) => asWorkspaceApproval(deployApproval, index)) });
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    await waitFor(() => expect(within(section()).getByText("52+")).toBeInTheDocument());
    expect(within(section()).getByText("2 decisions, 50+ approvals")).toBeInTheDocument();
  });

  it("shows at most `limit` items", async () => {
    serve();
    renderWithProviders(<AwaitingMyAnswer workspace="acme" limit={2} />);

    await screen.findByRole("link", { name: "Payments pilot scope" });
    expect(within(section()).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("link", { name: "Install guide" })).not.toBeInTheDocument();
  });

  it("says plainly when nothing is waiting", async () => {
    serve({ questions: [], approvals: [] });
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    expect(await screen.findByText("Nothing is waiting for your answer.")).toBeInTheDocument();
    expect(within(section()).queryByRole("listitem")).not.toBeInTheDocument();
  });

  it("names the failure and offers a retry that reads again", async () => {
    serve({ centerStatus: 500 });
    const user = userEvent.setup();
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load what is waiting for you.");
    const readsBefore = centerReads.length;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(centerReads.length).toBeGreaterThan(readsBefore));
  });

  it("still settles, with the Centro's own total, when the badge's count cannot be read", async () => {
    serve({ questionCount: 2 });
    server.use(
      http.get("/api/me/resolution-center/question-count", () =>
        HttpResponse.json({ detail: "Too many requests" }, { status: 429 }),
      ),
    );
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    expect(await screen.findByRole("link", { name: "Payments pilot scope" })).toBeInTheDocument();
    await waitFor(() => expect(within(section()).getByText("3")).toBeInTheDocument());
  });

  it("reads an unsupported decisions section as no decisions", async () => {
    serve();
    server.use(
      http.get("/api/me/resolution-center", ({ request }) => {
        const section = new URL(request.url).searchParams.get("section");
        return HttpResponse.json(
          section === "questions"
            ? { checked_at: "2026-12-11T10:00:00Z", questions: { status: "unsupported" } }
            : { checked_at: "2026-12-11T10:00:00Z", approvals: { status: "complete", items: [deployApproval] } },
        );
      }),
    );
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    expect(await screen.findByRole("link", { name: "Deploy the staging environment" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Payments pilot scope" })).not.toBeInTheDocument();
  });

  it("names the failure when the Centro reports a section as unavailable", async () => {
    serve();
    server.use(
      http.get("/api/me/resolution-center", () =>
        HttpResponse.json({ checked_at: "2026-12-11T10:00:00Z", questions: { status: "unavailable" } }),
      ),
    );
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load what is waiting for you.");
  });

  it("shows row-shaped placeholders while it loads, and names what is loading after two seconds", async () => {
    // The Centro never answers here, so the placeholders stay long enough for the label.
    serve();
    server.use(http.get("/api/me/resolution-center", () => new Promise<never>(() => {})));
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    expect(within(section()).getByTestId("awaiting-skeleton").closest("[aria-busy='true']")).not.toBeNull();
    const label = await screen.findByText("Loading what is waiting for you…", {}, { timeout: 3000 });
    expect(label).toHaveAttribute("role", "status");
    expect(section()).toContainElement(label);
  });

  it("lists only approvals when this server offers no decision requests", async () => {
    serve({ profile: { ...me, decision_requests_available: undefined } });
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    expect(await screen.findByRole("link", { name: "Deploy the staging environment" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Payments pilot scope" })).not.toBeInTheDocument();
    expect(countReads).toHaveLength(0);
    expect(centerReads).toHaveLength(0);
  });

  it("names the failure when the approvals list cannot be read", async () => {
    serve();
    server.use(
      http.get("/api/workspaces/acme/approvals", () => HttpResponse.json({ detail: "boom" }, { status: 500 })),
    );
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load what is waiting for you.");
  });

  it("writes its copy natively in Spanish", async () => {
    await i18n.changeLanguage("es");
    serve();
    renderWithProviders(<AwaitingMyAnswer workspace="acme" />);

    expect(await screen.findByRole("region", { name: "Para responder" })).toBeInTheDocument();
    expect(await screen.findAllByText("Espera tu decisión")).toHaveLength(2);
    expect(screen.getByText("Aprobación pendiente")).toBeInTheDocument();
  });
});

describe("AwaitingMyAnswer across every workspace", () => {
  it("reads without a workspace filter, names the workspace of each item and links the whole Centro", async () => {
    serve({
      workspaces: [
        { id: "ws-acme", slug: "acme", name: "Acme Platform" },
        { id: "ws-port", slug: "port", name: "Port Authority" },
      ],
      approvals: [{ ...deployApproval, workspace: "port" }],
    });
    renderWithProviders(<AwaitingMyAnswer />);

    const decision = await screen.findByRole("link", { name: "Payments pilot scope" });
    expect(decision).toHaveAttribute(
      "href",
      "/-/resolution-center?workspace=acme&board=board-delivery&question=q-pilot",
    );
    expect(within(decision.closest("li")!).getByText("Acme Platform")).toBeInTheDocument();
    const approval = screen.getByRole("link", { name: "Deploy the staging environment" });
    expect(approval).toHaveAttribute("href", "/port/approvals?approval=approval-deploy");
    expect(within(approval.closest("li")!).getByText("Port Authority")).toBeInTheDocument();
    expect(within(section()).getByRole("link", { name: "Open resolution center" })).toHaveAttribute(
      "href",
      "/-/resolution-center",
    );
    for (const url of [...centerReads, ...countReads]) expect(url.searchParams.has("workspace")).toBe(false);
  });

  it("counts the Centro's approvals page, open-ended when it was truncated", async () => {
    serve({ approvalsTruncated: true });
    renderWithProviders(<AwaitingMyAnswer />);

    await waitFor(() => expect(within(section()).getByText("3+")).toBeInTheDocument());
    expect(within(section()).getByText("2 decisions, 1+ approvals")).toBeInTheDocument();
  });

  it("names the failure and retries when the list of workspaces cannot be read", async () => {
    serve({ workspacesStatus: 500 });
    const user = userEvent.setup();
    renderWithProviders(<AwaitingMyAnswer />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load what is waiting for you.");
    expect(within(section()).queryByTestId("awaiting-skeleton")).not.toBeInTheDocument();
    serve();
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "Payments pilot scope" })).toBeInTheDocument();
  });

  it("leaves out items from workspaces the person can no longer see", async () => {
    serve({ workspaces: [{ id: "ws-port", slug: "port", name: "Port Authority" }], approvals: [] });
    renderWithProviders(<AwaitingMyAnswer />);

    expect(await screen.findByText("Nothing is waiting for your answer.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Payments pilot scope" })).not.toBeInTheDocument();
  });
});
