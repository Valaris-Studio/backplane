// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor } from "@/test/test-utils";

// How the import dialog behaves as a dialog: where focus goes, what closing
// does at each moment, and what the rest of the page learns from it. An
// import lands on the server before the person sees it, so no way of closing
// may lose track of a draft.
vi.mock("@/hooks/useWorkspaceAdmin", async () =>
  (await import("./import-role-state")).workspaceAdminMock,
);
vi.mock("sonner", () => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    message: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    dismiss: vi.fn(),
  });
  return { toast, Toaster: () => null };
});

import { roleState } from "./import-role-state";
import {
  COPY,
  PDF_FORMS,
  REOPEN_BUTTON,
  REPOSITORY,
  candidateCard,
  chooseCandidate,
  deferred,
  dialogButton,
  findStepOne,
  inDialog,
  landed,
  listRepository,
  listed,
  listedSkillSlugs,
  reachReview,
  receipt,
  refused,
  renderImportDialog,
  sourceBox,
  stepMarkers,
  stepTwoHeading,
  stubWorkspace,
  toastTexts,
  waitForImportCount,
  type ImportAnswer,
} from "./skill-import-harness";

const KEPT_TOAST =
  "Kept as a draft. Publish it from the skill's history when it is ready.";

beforeEach(() => {
  roleState.current = "admin";
  vi.clearAllMocks();
});

async function reopen(user: ReturnType<typeof renderImportDialog>["user"]) {
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  await user.click(screen.getByRole("button", { name: REOPEN_BUTTON }));
  await findStepOne();
}

describe("SkillImportDialog behaviour: steps and focus", () => {
  it("moves the step indicator forward with each step", async () => {
    stubWorkspace({ imports: [listed([PDF_FORMS]), landed()] });
    const { user } = renderImportDialog();
    await findStepOne();
    expect(stepMarkers()).toEqual(["1Source", "2Pick a skill", "3Review"]);

    await listRepository(user);
    await stepTwoHeading();
    expect(stepMarkers()).toEqual(["Source", "2Pick a skill", "3Review"]);

    await chooseCandidate(user);
    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(stepMarkers()).toEqual(["Source", "Pick a skill", "3Review"]);
  });

  it("names the step indicator for assistive technology", async () => {
    stubWorkspace();
    renderImportDialog();
    await findStepOne();

    const indicator = inDialog()
      .getAllByRole("list")
      .find((list) => (list.textContent ?? "").includes("Pick a skill"));

    expect(indicator).toHaveAccessibleName();
  });

  it("moves focus to the heading of the Pick a skill step", async () => {
    stubWorkspace();
    const { user } = renderImportDialog();
    await listRepository(user);

    const heading = await stepTwoHeading();

    await waitFor(() => expect(heading).toHaveFocus());
  });

  it("moves focus to the heading of the Review step", async () => {
    stubWorkspace({ imports: [listed([PDF_FORMS]), landed()] });
    const { user } = renderImportDialog();

    const heading = await reachReview(user);

    await waitFor(() => expect(heading).toHaveFocus());
  });

  it("keeps focus inside the dialog after going back to the Source step", async () => {
    stubWorkspace();
    const { user } = renderImportDialog();
    await listRepository(user);
    await stepTwoHeading();

    await user.click(dialogButton(COPY.back));

    const dialog = await findStepOne();
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe("SkillImportDialog behaviour: the list learns of every landing", () => {
  it("refreshes the skills list as soon as a draft lands, before any choice is made", async () => {
    stubWorkspace({ imports: [listed([PDF_FORMS]), landed()] });
    const { user } = renderImportDialog();
    await waitFor(() => expect(listedSkillSlugs()).toBe(""));

    await reachReview(user);

    await waitFor(() => expect(listedSkillSlugs()).toBe("pdf-forms"));
  });

  it("does not refetch the list for a listing", async () => {
    const observed = stubWorkspace();
    const { user } = renderImportDialog();
    await findStepOne();
    await waitFor(() => expect(observed.skillListFetches).toBeGreaterThan(0));
    const fetchesBefore = observed.skillListFetches;

    await listRepository(user);
    await stepTwoHeading();
    await new Promise((settle) => setTimeout(settle, 60));

    expect(observed.skillListFetches).toBe(fetchesBefore);
  });

  it("refreshes the list again after a publish", async () => {
    const observed = stubWorkspace({ imports: [listed([PDF_FORMS]), landed()] });
    const { user } = renderImportDialog();
    await reachReview(user);
    await waitFor(() => expect(listedSkillSlugs()).toBe("pdf-forms"));
    const fetchesBefore = observed.skillListFetches;

    await user.click(dialogButton(COPY.publish));

    await waitFor(() =>
      expect(observed.skillListFetches).toBeGreaterThan(fetchesBefore),
    );
  });
});

describe("SkillImportDialog behaviour: closing", () => {
  it("closes on Escape from the Source step without sending anything", async () => {
    const observed = stubWorkspace();
    const { onImported, onOpenChange, user } = renderImportDialog();
    await findStepOne();
    await user.type(sourceBox(), REPOSITORY);

    await user.keyboard("{Escape}");

    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
    expect(observed.importBodies).toEqual([]);
    expect(onImported).not.toHaveBeenCalled();
  });

  it("closes on Escape from the Pick a skill step without importing anything", async () => {
    const observed = stubWorkspace();
    const { onImported, onOpenChange, user } = renderImportDialog();
    await listRepository(user);
    await stepTwoHeading();
    await user.click(candidateCard("pdf-forms"));

    await user.keyboard("{Escape}");

    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
    expect(observed.importBodies).toHaveLength(1);
    expect(onImported).not.toHaveBeenCalled();
    expect(toastTexts()).not.toContain(KEPT_TOAST);
  });

  it("treats Escape on the Review step as Keep as draft", async () => {
    const observed = stubWorkspace({ imports: [listed([PDF_FORMS]), landed()] });
    const { onImported, onOpenChange, user } = renderImportDialog();
    await reachReview(user);

    await user.keyboard("{Escape}");

    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
    expect(onImported).toHaveBeenCalledTimes(1);
    expect(onImported).toHaveBeenCalledWith("pdf-forms");
    expect(toastTexts()).toContain(KEPT_TOAST);
    expect(observed.discardDeletes).toEqual([]);
    expect(observed.publishPosts).toEqual([]);
  });

  it("treats the close button on the Review step as Keep as draft", async () => {
    const observed = stubWorkspace({ imports: [listed([PDF_FORMS]), landed()] });
    const { onImported, onOpenChange, user } = renderImportDialog();
    await reachReview(user);

    await user.click(inDialog().getAllByRole("button", { name: "Close" })[0]!);

    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
    expect(onImported).toHaveBeenCalledWith("pdf-forms");
    expect(toastTexts()).toContain(KEPT_TOAST);
    expect(observed.discardDeletes).toEqual([]);
  });

  it("says nothing about a draft when an unchanged import is closed with Escape", async () => {
    stubWorkspace({
      imports: [
        listed([PDF_FORMS]),
        landed(receipt({ status: "unchanged", version: 2 })),
      ],
    });
    const { onOpenChange, user } = renderImportDialog();
    await reachReview(user, "Already up to date");

    await user.keyboard("{Escape}");

    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
    expect(toastTexts()).not.toContain(KEPT_TOAST);
  });
});

describe("SkillImportDialog behaviour: closing while a request is in flight", () => {
  it("drops a listing that answers after the dialog was closed", async () => {
    const answer = deferred<ImportAnswer>();
    const observed = stubWorkspace({ imports: [() => answer.promise] });
    const { onImported, onOpenChange, user } = renderImportDialog();
    await listRepository(user);
    await waitForImportCount(observed, 1);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
    answer.resolve(listed([PDF_FORMS]));

    await reopen(user);
    expect(sourceBox()).toHaveValue("");
    expect(stepMarkers()).toEqual(["1Source", "2Pick a skill", "3Review"]);
    expect(inDialog().queryByText("Fill and extract PDF forms.")).not.toBeInTheDocument();
    expect(onImported).not.toHaveBeenCalled();
  });

  it("leaves a draft that lands after the dialog was closed as a draft, and the list shows it", async () => {
    const answer = deferred<ImportAnswer>();
    const observed = stubWorkspace({
      imports: [listed([PDF_FORMS]), () => answer.promise],
    });
    const { onOpenChange, user } = renderImportDialog();
    await listRepository(user);
    await chooseCandidate(user);
    await waitForImportCount(observed, 2);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
    answer.resolve(landed());

    await waitFor(() => expect(listedSkillSlugs()).toBe("pdf-forms"));
    expect(observed.discardDeletes).toEqual([]);
    expect(observed.publishPosts).toEqual([]);
  });

  it("starts clean when reopened after such a landing, not on the review of the old draft", async () => {
    const answer = deferred<ImportAnswer>();
    const observed = stubWorkspace({
      imports: [listed([PDF_FORMS]), () => answer.promise],
    });
    const { user } = renderImportDialog();
    await listRepository(user);
    await chooseCandidate(user);
    await waitForImportCount(observed, 2);
    await user.keyboard("{Escape}");
    answer.resolve(landed());
    await waitFor(() => expect(listedSkillSlugs()).toBe("pdf-forms"));

    await reopen(user);

    expect(stepMarkers()).toEqual(["1Source", "2Pick a skill", "3Review"]);
    expect(
      inDialog().queryByRole("heading", { name: COPY.createdTitle }),
    ).not.toBeInTheDocument();
    expect(sourceBox()).toHaveValue("");
  });

  it("does not send the import twice when Import as draft is pressed again while it is in flight", async () => {
    const answer = deferred<ImportAnswer>();
    const observed = stubWorkspace({
      imports: [listed([PDF_FORMS]), () => answer.promise],
    });
    const { user } = renderImportDialog();
    await listRepository(user);
    await chooseCandidate(user);
    await waitForImportCount(observed, 2);

    const again = inDialog().queryByRole("button", { name: COPY.importAsDraft });
    if (again) await user.click(again);

    expect(observed.importBodies).toHaveLength(2);
    answer.resolve(landed());
    await inDialog().findByRole("heading", { name: COPY.createdTitle });
  });
});

describe("SkillImportDialog behaviour: reopening", () => {
  it("starts on an empty Source step after a finished import", async () => {
    stubWorkspace({ imports: [listed([PDF_FORMS]), landed()] });
    const { user } = renderImportDialog();
    await reachReview(user);
    await user.click(dialogButton(COPY.keepDraft));

    await reopen(user);

    expect(sourceBox()).toHaveValue("");
    expect(stepMarkers()).toEqual(["1Source", "2Pick a skill", "3Review"]);
  });

  it("forgets an error from the last time it was open", async () => {
    const refusal = "GitHub did not answer in time. Try again.";
    stubWorkspace({
      imports: [refused(504, "source_timeout", "GitHub did not answer in time")],
    });
    const { user } = renderImportDialog();
    await listRepository(user);
    await inDialog().findByText(refusal);
    await user.keyboard("{Escape}");

    await reopen(user);

    expect(inDialog().queryByText(refusal)).not.toBeInTheDocument();
    expect(sourceBox()).toHaveValue("");
  });

  it("forgets what was typed when it was closed from the Source step", async () => {
    stubWorkspace();
    const { user } = renderImportDialog();
    await findStepOne();
    await user.type(sourceBox(), "anthropics/sk");
    await user.keyboard("{Escape}");

    await reopen(user);

    expect(sourceBox()).toHaveValue("");
  });

  it("fills in the source it was given again each time it opens", async () => {
    stubWorkspace();
    const { user } = renderImportDialog({ source: REPOSITORY, ref: null });
    await findStepOne();
    await user.clear(sourceBox());
    await user.type(sourceBox(), "someone/else");
    await user.keyboard("{Escape}");

    await reopen(user);

    expect(sourceBox()).toHaveValue(REPOSITORY);
  });
});

describe("SkillImportDialog behaviour: closed", () => {
  it("renders nothing and sends nothing while it is closed", async () => {
    const observed = stubWorkspace();
    const { user } = renderImportDialog();
    await findStepOne();
    await user.keyboard("{Escape}");

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(observed.importBodies).toEqual([]);
  });
});
