// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { fireEvent } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { ContextLink } from "@/components/shared/ContextLink";
import { renderBrowserNavigationRouter } from "@/test/navigation-router";
import { http, HttpResponse, server } from "@/test/msw-server";
import { act, screen, userEvent, waitFor, within } from "@/test/test-utils";
import { decisionLink, resolutionCenterLink } from "../decision-links";
import { ResolutionCenter } from "../ResolutionCenter";

const path = resolutionCenterLink();
const scope = resolutionCenterLink("north");
const stamp = "2026-12-18T13:00:00Z";
const questions = Array.from({ length: 104 }, (_, index) => ({
  id: "decision-" + (index + 1), question: "Review route " + (index + 1) + "?",
  workspace: "north", board_id: null, source_type: "note", source_scope: "workspace",
  source_id: "note", source_title: "Schedule", sent_at: stamp, board_frozen: false,
  sender_id: "alex", sender_name: "Alex", responder_id: "user-me", responder_name: "Ana",
}));
const selected = questions[31]!;
const detail = decisionLink("north", null, selected.id);

beforeEach(() => {
  sessionStorage.clear();
  server.use(
    http.get("/api/auth/modes", () => HttpResponse.json({ companion_enabled: false })),
    http.get("/api/me", () => HttpResponse.json({ id: "user-me", name: "Ana", email: "ana@example.test" })),
    http.get("/api/workspaces", () => HttpResponse.json([
      { slug: "north", id: "w", name: "North" }, { slug: "south", id: "s", name: "South" },
    ])),
    http.get("/api/me/resolution-center", ({ request }) => {
      const params = new URL(request.url).searchParams;
      const section = params.get("section")!;
      const data = params.get("workspace") === "north" && section === "questions" ? questions : [];
      const offset = Number(params.get("cursor") ?? 0);
      const items = data.slice(offset, offset + 20);
      const status = data.length > offset + items.length ? "truncated" : "complete";
      return HttpResponse.json({ checked_at: stamp, [section]: {
        items, total: data.length, status, next_cursor: status === "truncated" ? String(offset + 20) : null,
      } });
    }),
    http.get("/api/workspaces/north/decision-requests/" + selected.id, () => HttpResponse.json(selected)),
    http.get("/api/workspaces/north/notes/note", () => HttpResponse.json({
      id: "note", board_id: null, workspace_id: "w", title: "Schedule", content: "Authorized reference",
    })),
  );
});

function mount(initial = scope) {
  return renderBrowserNavigationRouter([
    { path, element: <ResolutionCenter /> },
    { path: "/", element: <ContextLink to={detail}>Home preview</ContextLink> },
  ], initial);
}

const back = () => screen.getByRole("link", { name: "Back to decisions" });

async function openSecondPage() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Next page" }));
  const opener = await screen.findByRole("link", { name: selected.question });
  opener.focus();
  await user.keyboard("{Enter}");
  await screen.findByText("Authorized reference");
  return user;
}

it.each(["Back to decisions", "browser back"])("returns to row 32 of 104 with %s", async action => {
  const { router } = mount();
  const user = await openSecondPage();
  expect(back()).toHaveAttribute("href", scope);
  if (action === "browser back") await act(async () => { await router.navigate(-1); });
  else await user.click(back());
  await screen.findByRole("button", { name: "First page" });
  await waitFor(() => expect(router.state.location.search).toBe("?scope=north"));
  expect(router.state.location.key).toBe("origin");
  const opener = await screen.findByRole("link", { name: selected.question });
  await waitFor(() => expect(opener).toHaveFocus());
  expect(screen.queryByRole("link", { name: questions[0]!.question })).toBeNull();
});

it("reveals the selected row in the desktop inbox without giving it focus", async () => {
  const original = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
  const revealed: Element[] = [];
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true, value(this: Element) { revealed.push(this); },
  });
  try {
    mount();
    await openSecondPage();
    const inbox = within(document.querySelector<HTMLElement>('[data-panel-body="0"]')!);
    const current = await inbox.findByRole("link", { current: "page" });
    expect(current).toHaveTextContent(selected.question);
    expect(current).not.toHaveFocus();
    expect(revealed).toContain(current);
  } finally {
    if (original) Object.defineProperty(Element.prototype, "scrollIntoView", original);
    else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  }
});

it.each(["external", "home"])("uses the scoped list for %s arrivals", async origin => {
  const user = userEvent.setup();
  const { router } = mount(origin === "external" ? detail : "/");
  if (origin === "home") await user.click(screen.getByRole("link", { name: "Home preview" }));
  await screen.findByText("Authorized reference");
  await user.click(back());
  await screen.findByRole("link", { name: questions[0]!.question });
  expect(router.state.location.pathname + router.state.location.search).toBe(scope);
  expect(router.state.historyAction).toBe("PUSH");
});

it("leaves a modified click alone and honors a new workspace", async () => {
  const { router } = mount();
  const user = await openSecondPage();
  let intercepted = false;
  document.addEventListener("click", event => {
    intercepted = event.defaultPrevented;
    event.preventDefault();
  }, { once: true });
  fireEvent.click(back(), { metaKey: true });
  expect(intercepted).toBe(false);
  expect(router.state.location.pathname + router.state.location.search).toBe(detail);
  await user.click(screen.getByRole("button", { name: /Workspace North/ }));
  await user.click(await screen.findByRole("option", { name: "South" }));
  await waitFor(() => expect(router.state.location.search).toBe("?scope=south"));
  expect(screen.queryByText(selected.question)).toBeNull();
});
