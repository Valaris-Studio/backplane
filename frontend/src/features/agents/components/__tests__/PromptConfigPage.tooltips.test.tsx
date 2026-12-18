// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { Routes, Route } from "react-router-dom";
import { act } from "@testing-library/react";
import {
  renderWithProviders,
  screen,
  userEvent,
  waitFor,
  within,
} from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { PromptConfigPage } from "../PromptConfigPage";

const SLUG = "test-ws";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

function registerHandlersWithOneStage() {
  server.use(
    http.get(`/api/workspaces/${SLUG}/config`, () =>
      HttpResponse.json({
        max_rework_attempts: 3,
        card_cooldown_hours: 1,
        commit_message_template: "",
        pr_description_template: "",
        pipeline_config: {
          version: 1,
          stages: [{ role: "implementer", llm: { stage: "implement" } }],
        },
        version: 1,
      }),
    ),
    http.get(`/api/workspaces/${SLUG}/prompt-configs/defaults`, () =>
      HttpResponse.json([
        {
          role: "implementer",
          stage: "implement",
          slug: "implementer-implement",
          description: "Write the code.",
          default_content: "Implement the card {{.CardID}}",
          template_variables: ["CardID", "Title", "ProjectDirectives"],
        },
      ]),
    ),
    http.get(`/api/workspaces/${SLUG}/prompt-configs`, () =>
      HttpResponse.json([]),
    ),
  );
}

function renderPage(initialEntries: string[] = [`/${SLUG}/agents/prompts`]) {
  return renderWithProviders(
    <Routes>
      <Route path="/:slug/agents/prompts" element={<PromptConfigPage />} />
    </Routes>,
    { routerProps: { initialEntries } },
  );
}

// RichTooltip (ruling 29.2, corrected). Around a focusable child, the child is
// the trigger and carries the description while the tip shows; that tip holds
// text only. Around plain text whose detail panel opens on click or Enter, the
// text sits in one focusable element that says it is a button (case 3) and
// shows the tip on hover and focus.
function plainTrigger(text: HTMLElement): HTMLElement {
  const trigger = text.closest<HTMLElement>('[tabindex="0"]');
  if (!trigger) throw new Error("no focusable help trigger around this text");
  // Each of these opens a detail panel, so it says it is a button (case 3).
  expect(trigger).toHaveAttribute("role", "button");
  expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  return trigger;
}

async function expectTip(text: RegExp) {
  await waitFor(() => expect(screen.getByRole("tooltip")).toHaveTextContent(text));
  return screen.getByRole("tooltip");
}

describe("PromptConfigPage — tooltips", () => {
  it("makes the Create New Stage button its own help trigger, with no wrapper control around it", async () => {
    registerHandlersWithOneStage();
    renderPage();

    const button = await screen.findByRole("button", { name: /create new stage/i });
    expect(button.tagName).toBe("BUTTON");
    expect(button.parentElement?.closest('[role="button"], [tabindex="0"]')).toBeNull();
  });

  it("shows the Create New Stage help on hover and on keyboard focus, describing the button", async () => {
    registerHandlersWithOneStage();
    renderPage();
    const user = userEvent.setup();

    const button = await screen.findByRole("button", { name: /create new stage/i });
    await user.hover(button);
    await expectTip(/pair that does not yet appear/i);
    await user.unhover(button);
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());

    act(() => button.focus());
    const tip = await expectTip(/pair that does not yet appear/i);
    expect(button).toHaveAttribute("aria-describedby", tip.id);
  });

  it("puts the Create New Stage help's pipeline link on the page, next in Tab order, and keeps the tip free of links", async () => {
    registerHandlersWithOneStage();
    renderPage();
    const user = userEvent.setup();

    const button = await screen.findByRole("button", { name: /create new stage/i });
    const link = screen.getByRole("link", { name: /edit pipeline/i });
    expect(link).toHaveAttribute("href", `/${SLUG}/runner/pipeline`);

    // A link inside the tip cannot be reached by keyboard; beside the button it is the next stop.
    act(() => button.focus());
    const tip = await expectTip(/pair that does not yet appear/i);
    expect(within(tip).queryByRole("link")).toBeNull();
    // The rest of the help still reads inside the tip.
    expect(tip.textContent?.length ?? 0).toBeGreaterThan(200);
    await user.tab();
    expect(link).toHaveFocus();
  });

  it("shows the editor help on the textarea itself, by hover and by focus", async () => {
    registerHandlersWithOneStage();
    renderPage();
    const user = userEvent.setup();

    await user.click(await screen.findByText("implement"));
    const overrideLabel = await screen.findByText(/Create Custom Override/i);
    await user.click(overrideLabel.closest("button") as HTMLElement);

    const textarea = await screen.findByPlaceholderText(/Enter your custom prompt/i);
    await user.hover(textarea);
    const tip = await expectTip(/Plain textarea/i);
    // The textarea takes focus as the editor opens; either way it is described by the tip.
    act(() => textarea.focus());
    expect(textarea).toHaveAttribute("aria-describedby", tip.id);
  });

  it("opens the template-variables help on hover and lists every variable as a row from the keyboard", async () => {
    registerHandlersWithOneStage();
    renderPage();
    const user = userEvent.setup();

    await user.click(await screen.findByText("implement"));
    const trigger = plainTrigger(await screen.findByText(/Template Variables/i));
    // One element, nothing interactive nested inside it (29.2 corrected, case 3).
    expect(trigger.querySelector("button, a[href], input, select, textarea")).toBeNull();

    await user.hover(trigger);
    await expectTip(/substitutes at render time/i);

    act(() => trigger.focus());
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(dialog).toHaveTextContent("{{.CardID}}");
    expect(dialog).toHaveTextContent("{{.Title}}");
    expect(dialog).toHaveTextContent("{{.ProjectDirectives}}");
    expect(dialog).toHaveTextContent("{{.ReviewHistory}}");
    expect(dialog).toHaveTextContent("{{.ActionPlan}}");
    expect(dialog).toHaveTextContent("{{.WorkspaceSlug}}");
    expect(dialog).toHaveTextContent("{{.BoardID}}");
    expect(dialog).toHaveTextContent("{{.ExecutionID}}");
  });

  it("opens the stage-list help from the Default word, on focus and on click", async () => {
    registerHandlersWithOneStage();
    renderPage();
    const user = userEvent.setup();

    const trigger = plainTrigger(await screen.findByText(/^Default$/));
    act(() => trigger.focus());
    await expectTip(/layer the runner will end up using/i);

    await user.click(trigger);
    const dialog = await screen.findByRole("dialog");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(dialog).toHaveTextContent(/platform-shipped prompt/i);
    expect(dialog).toHaveTextContent(/Custom vN/);
  });

  it("opens the deep-link hint help from the stage hint text, from the keyboard", async () => {
    registerHandlersWithOneStage();
    renderPage(
      [`/${SLUG}/agents/prompts?role=security-auditor&stage=security_review`],
    );
    const user = userEvent.setup();

    // The create dialog auto-opens from the deep link — the hint is present.
    const trigger = plainTrigger(await screen.findByText(/Lowercase token; must match the/i));
    await user.hover(trigger);
    await expectTip(/exact lowercase token/i);

    act(() => trigger.focus());
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: /exact lowercase token/i });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(dialog).toHaveTextContent(/exact lowercase token/i);
  });
});
