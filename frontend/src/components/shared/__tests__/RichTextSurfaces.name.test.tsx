// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { renderWithProviders, screen, waitFor } from "@/test/test-utils";
import RichTextEditor from "@/components/shared/RichTextEditorImpl";
import { RichTextRenderer } from "@/components/shared/RichTextRenderer";

// tiptap makes every surface a textbox; a textbox needs a name (axe aria-input-field-name),
// and a surface that only shows text says it is read-only.
describe("rich text surfaces carry the name their host gives them", () => {
  it("names the editing surface", async () => {
    renderWithProviders(<RichTextEditor content="<p>Plan</p>" onChange={() => {}} ariaLabel="Note text" />);

    await waitFor(() => expect(screen.getByRole("textbox", { name: "Note text" })).toBeInTheDocument());
  });

  it("names the reading surface and marks it read-only", async () => {
    renderWithProviders(<RichTextRenderer content="<p>Plan</p>" ariaLabel="Note text" />);

    const surface = await screen.findByRole("textbox", { name: "Note text" });
    expect(surface).toHaveAttribute("aria-readonly", "true");
  });
});
