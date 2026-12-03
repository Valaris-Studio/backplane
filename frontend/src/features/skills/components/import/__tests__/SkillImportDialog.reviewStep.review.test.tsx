// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { toast } from "sonner";
import { screen, waitFor, within } from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";

// Review of the skills frontend, on step 3 of the import dialog.
//   M2   A first import is the receipt's status "created", whatever its
//        number: a slug whose only draft was discarded is taken over at the
//        next number (version 3, say), and there are no earlier versions.
//   L3   "Keep as draft" tells a member who cannot publish who can.
//   409  `archived_skill_draft_kept` has its own sentence.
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
  SLUG,
  dialogButton,
  inDialog,
  landed,
  listed,
  reachReview,
  receipt,
  renderImportDialog,
  stubWorkspace,
  toastTexts,
  type ReceiptFixture,
} from "./skill-import-harness";

const KEPT_PUBLISHER =
  "Kept as a draft. Publish it from the skill's history when it is ready.";
const KEPT_MEMBER =
  "Kept as a draft. Someone who can manage skills has to publish it.";
const FIRST_IMPORT_DISCARD =
  "The imported skill is removed from the workspace. You can import it again later.";

beforeEach(() => {
  roleState.current = "admin";
  vi.clearAllMocks();
});

async function reviewOf(landedReceipt: ReceiptFixture) {
  const observed = stubWorkspace({
    imports: [listed([PDF_FORMS]), landed(landedReceipt)],
    skills: [],
  });
  const rendered = renderImportDialog();
  await reachReview(rendered.user, COPY.createdTitle);
  return { observed, ...rendered };
}

function confirmDiscardDialog() {
  return screen.findByRole("dialog", { name: COPY.discardTitle });
}

describe("Import review step review: a first import at a reused slug", () => {
  // The slug's only draft was discarded twice before: this import takes the
  // emptied skill over as version 3.
  const TAKEOVER = receipt({ status: "created", version: 3, diff_from_version: null });

  it("is still a first import on the review", async () => {
    // PIN: the header and the badge already follow status and the real number.
    await reviewOf(TAKEOVER);

    expect(
      inDialog().getByRole("heading", { name: COPY.createdTitle }),
    ).toBeInTheDocument();
    expect(inDialog().getAllByText(/version 3\b/i)).not.toHaveLength(0);
  });

  it("asks to discard it as a first import, with no earlier versions to speak of", async () => {
    const { user } = await reviewOf(TAKEOVER);

    await user.click(dialogButton(COPY.discard));

    const confirm = await confirmDiscardDialog();
    expect(within(confirm).getByText(FIRST_IMPORT_DISCARD)).toBeInTheDocument();
    expect(within(confirm).queryByText(/Earlier versions/)).not.toBeInTheDocument();
    expect(within(confirm).queryByText(/Version 3 is removed/)).not.toBeInTheDocument();
  });

  it("deletes version 3 when the person confirms", async () => {
    // PIN: the number sent is the receipt's, not 1.
    const { observed, user } = await reviewOf(TAKEOVER);
    await user.click(dialogButton(COPY.discard));
    const confirm = await confirmDiscardDialog();

    await user.click(within(confirm).getByRole("button", { name: COPY.discard }));

    await waitFor(() => expect(observed.discardDeletes).toEqual(["pdf-forms@3"]));
  });
});

describe("Import review step review: Keep as draft for someone who cannot publish", () => {
  it("tells a member who can import but not publish that someone else publishes it", async () => {
    roleState.current = "member";
    const { onImported, user } = await reviewOf(receipt());
    await inDialog().findByText(
      "Someone who can manage skills has to publish this draft.",
    );

    await user.click(dialogButton(COPY.keepDraft));

    await waitFor(() => expect(onImported).toHaveBeenCalledWith("pdf-forms"));
    expect(toastTexts()).toContain(KEPT_MEMBER);
    expect(toastTexts()).not.toContain(KEPT_PUBLISHER);
  });

  it("still tells someone who can publish where to publish it", async () => {
    // PIN: the publisher's sentence is unchanged.
    const { onImported, user } = await reviewOf(receipt());

    await user.click(dialogButton(COPY.keepDraft));

    await waitFor(() => expect(onImported).toHaveBeenCalledWith("pdf-forms"));
    expect(toastTexts()).toContain(KEPT_PUBLISHER);
    expect(toastTexts()).not.toContain(KEPT_MEMBER);
  });
});

describe("Import review step review: the skill was archived before the discard", () => {
  it("says the only version of an archived skill cannot be discarded, and keeps the review", async () => {
    const { onOpenChange, user } = await reviewOf(receipt());
    server.use(
      http.delete("/api/workspaces/" + SLUG + "/skills/:skillSlug/versions/:n", () =>
        HttpResponse.json(
          {
            detail:
              "The only version of an archived skill cannot be discarded; unarchive it first",
            error_code: "archived_skill_draft_kept",
            error_params: {},
            context: null,
          },
          { status: 409 },
        ),
      ),
    );
    await user.click(dialogButton(COPY.discard));
    const confirm = await confirmDiscardDialog();

    await user.click(within(confirm).getByRole("button", { name: COPY.discard }));

    await waitFor(() =>
      expect(vi.mocked(toast.error)).toHaveBeenCalledWith(
        "This is the only version of an archived skill, so it cannot be discarded. Unarchive the skill first.",
      ),
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(inDialog().getByRole("heading", { name: COPY.createdTitle })).toBeInTheDocument();
  });
});
