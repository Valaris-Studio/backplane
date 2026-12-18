// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import i18n from "@/i18n/config";
import { useCurrentUser } from "@/features/notifications/api/use-current-user";
import { http, HttpResponse, server } from "@/test/msw-server";
import { renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import { WorkspaceStatusSentence } from "../WorkspaceStatusSentence";

const SLUG = "acme";

function connection(id: string, lastError: string | null) {
  return { id, workspace_id: "ws", provider: "github", account_login: id, last_error: lastError };
}

function approvals(count: number) {
  return Array.from({ length: count }, (_, index) => ({ id: `approval-${index}`, status: "pending" }));
}

const reads = { git: 0, approvals: 0 };

function failing() {
  return HttpResponse.json({ detail: "Upstream unavailable" }, { status: 503 });
}

function serve({
  connections = [connection("ok", null), connection("broken", "Token expired")],
  pendingApprovals = approvals(1),
  decisions = 2,
  inflight = 1,
  gitFails = false,
  approvalsFail = false,
}: {
  connections?: unknown[];
  pendingApprovals?: unknown[];
  decisions?: number;
  inflight?: number;
  gitFails?: boolean;
  approvalsFail?: boolean;
} = {}) {
  server.use(
    http.get("/api/me", () =>
      HttpResponse.json({ id: "ana", email: "ana@example.test", name: "Ana", avatar_url: null, decision_requests_available: true }),
    ),
    http.get(`/api/workspaces/${SLUG}/git-connections`, () => {
      reads.git += 1;
      return gitFails ? failing() : HttpResponse.json(connections);
    }),
    http.get(`/api/workspaces/${SLUG}/approvals`, ({ request }) => {
      reads.approvals += 1;
      expect(new URL(request.url).searchParams.get("status")).toBe("pending");
      return approvalsFail ? failing() : HttpResponse.json(pendingApprovals);
    }),
    http.get("/api/me/resolution-center/question-count", () => HttpResponse.json({ count: decisions, workspace: SLUG })),
    // The in-flight list is served whole (the backend does not page status=inflight).
    http.get(`/api/workspaces/${SLUG}/executions`, ({ request }) => {
      expect(new URL(request.url).searchParams.get("status")).toBe("inflight");
      return HttpResponse.json(
        Array.from({ length: inflight }, (_, index) => ({ id: `execution-${index}`, agent_id: "runner-1" })),
      );
    }),
  );
}

// The profile is read by the app shell; the sentence only observes it.
function WithProfile({ children }: { children: ReactNode }) {
  useCurrentUser();
  return <>{children}</>;
}

function renderSentence(props: Partial<Parameters<typeof WorkspaceStatusSentence>[0]> = {}) {
  const onShowOverdue = vi.fn();
  const view = renderWithProviders(
    <WithProfile>
      <WorkspaceStatusSentence slug={SLUG} overdueCount={3} onShowOverdue={onShowOverdue} {...props} />
    </WithProfile>,
  );
  return { ...view, onShowOverdue };
}

beforeEach(async () => {
  reads.git = 0;
  reads.approvals = 0;
  await i18n.changeLanguage("en");
});

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("WorkspaceStatusSentence", () => {
  it("links every clause to the list that shows exactly its figure", async () => {
    serve();
    renderSentence();

    const sentence = await screen.findByRole("navigation", { name: "What needs attention" });
    await waitFor(() =>
      expect(within(sentence).getByRole("link", { name: "2 decisions waiting on you" })).toHaveAttribute(
        "href",
        "/-/resolution-center?scope=acme",
      ),
    );
    expect(within(sentence).getByRole("link", { name: "1 Git connection failing" })).toHaveAttribute(
      "href",
      "/acme/settings#integrations",
    );
    expect(within(sentence).getByRole("link", { name: "1 pending approval" })).toHaveAttribute("href", "/acme/approvals");
    expect(within(sentence).getByRole("link", { name: "1 execution in progress" })).toHaveAttribute(
      "href",
      "/acme/runner/activity?status=inflight",
    );
  });

  it("orders clauses by what is broken, then what waits on the person, then what is late, then what runs", async () => {
    serve();
    renderSentence();

    const sentence = await screen.findByRole("navigation", { name: "What needs attention" });
    await waitFor(() => expect(within(sentence).getAllByRole("listitem")).toHaveLength(5));
    expect(within(sentence).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "1 Git connection failing",
      "2 decisions waiting on you",
      "1 pending approval",
      "3 overdue cards, see them on each board",
      "1 execution in progress",
    ]);
  });

  it("shows every board's overdue cards in place instead of linking to a list that does not exist", async () => {
    serve();
    const user = userEvent.setup();
    const { onShowOverdue } = renderSentence();

    await user.click(await screen.findByRole("button", { name: "3 overdue cards, see them on each board" }));

    expect(onShowOverdue).toHaveBeenCalledTimes(1);
  });

  it("marks each clause with its lamp", async () => {
    serve();
    renderSentence();

    await screen.findByRole("link", { name: "2 decisions waiting on you" });
    const lampOf = (name: string) =>
      screen.getByRole(name.includes("overdue") ? "button" : "link", { name }).querySelector("[data-lamp]")?.getAttribute("data-lamp");
    expect(lampOf("1 Git connection failing")).toBe("failure");
    expect(lampOf("2 decisions waiting on you")).toBe("waiting");
    expect(lampOf("1 pending approval")).toBe("waiting");
    expect(lampOf("3 overdue cards, see them on each board")).toBe("overdue");
    expect(lampOf("1 execution in progress")).toBe("live");
  });

  it("caps pending approvals at the list's limit instead of claiming an exact number", async () => {
    serve({ pendingApprovals: approvals(50) });
    renderSentence();

    expect(await screen.findByRole("link", { name: "50+ pending approvals" })).toBeInTheDocument();
  });

  it("leaves out clauses whose figure is zero", async () => {
    serve({ connections: [connection("ok", null)], pendingApprovals: [], inflight: 0 });
    renderSentence();

    await screen.findByRole("link", { name: "2 decisions waiting on you" });
    await waitFor(() => expect(reads.approvals).toBeGreaterThan(0));
    expect(screen.queryByText(/Git connection/)).not.toBeInTheDocument();
    expect(screen.queryByText(/pending approval/)).not.toBeInTheDocument();
    expect(screen.queryByText(/in progress/)).not.toBeInTheDocument();
  });

  it("counts every execution the in-flight list returns, past the usual page size", async () => {
    serve({ inflight: 120 });
    renderSentence();

    expect(await screen.findByRole("link", { name: "120 executions in progress" })).toBeInTheDocument();
  });

  it("says a calm plain sentence when nothing needs the person, once every source has answered", async () => {
    serve({ connections: [], pendingApprovals: [], decisions: 0, inflight: 0 });
    renderSentence({ overdueCount: 0 });

    expect(await screen.findByText("Nothing needs your attention right now.")).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("does not claim calm while its sources are still loading", () => {
    serve({ connections: [], pendingApprovals: [], decisions: 0, inflight: 0 });
    renderSentence({ overdueCount: undefined });

    expect(screen.queryByText("Nothing needs your attention right now.")).not.toBeInTheDocument();
  });

  it("never reads a failed source as calm: it says what it could not check and retries it", async () => {
    serve({ connections: [], pendingApprovals: [], decisions: 0, inflight: 0, approvalsFail: true });
    const user = userEvent.setup();
    renderSentence({ overdueCount: 0 });

    const unchecked = await screen.findByText("Could not check pending approvals.");
    expect(screen.queryByText("Nothing needs your attention right now.")).not.toBeInTheDocument();

    serve({ connections: [], pendingApprovals: [], decisions: 0, inflight: 0 });
    const readsBefore = reads.approvals;
    await user.click(within(unchecked.closest("[role='status']")!).getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(reads.approvals).toBeGreaterThan(readsBefore));
    expect(await screen.findByText("Nothing needs your attention right now.")).toBeInTheDocument();
  });

  it("keeps the clauses it could read lit and names every source it could not", async () => {
    serve({ gitFails: true, approvalsFail: true });
    renderSentence();

    expect(await screen.findByRole("link", { name: "2 decisions waiting on you" })).toBeInTheDocument();
    expect(await screen.findByText("Could not check Git connections and pending approvals.")).toBeInTheDocument();
    expect(screen.queryByText(/Git connection failing/)).not.toBeInTheDocument();
  });

  it("says what it could not check in Spanish", async () => {
    await i18n.changeLanguage("es");
    serve({ gitFails: true });
    renderSentence();

    expect(await screen.findByText("No pudimos comprobar las conexiones de Git.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });

  it("writes the sentence natively in Spanish", async () => {
    await i18n.changeLanguage("es");
    serve();
    renderSentence();

    const sentence = await screen.findByRole("navigation", { name: "Lo que necesita atención" });
    await waitFor(() => expect(within(sentence).getAllByRole("listitem")).toHaveLength(5));
    expect(within(sentence).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "1 conexión de Git con error",
      "2 decisiones te esperan",
      "1 aprobación pendiente",
      "3 tarjetas vencidas, verlas en cada tablero",
      "1 ejecución en curso",
    ]);
  });
});
