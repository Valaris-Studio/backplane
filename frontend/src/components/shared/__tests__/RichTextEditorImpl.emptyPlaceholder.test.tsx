// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// An empty description or note used to reach TipTap as a document with no block at all,
// so the placeholder had no line to sit on and never drew. The editable editor now starts
// an empty content from one empty paragraph, without that ever counting as an edit.
import { describe, it, expect, beforeAll, vi } from "vitest";
import { renderWithProviders, userEvent, waitFor } from "@/test/test-utils";
import RichTextEditor from "@/components/shared/RichTextEditorImpl";

vi.mock("@/hooks/useImageUpload", () => ({
  useImageUpload: () => ({ uploadImage: vi.fn(), isUploading: false }),
}));
vi.mock("@/hooks/useFileUpload", () => ({
  useFileUpload: () => ({ uploadFile: vi.fn(), isUploading: false }),
}));

// prosemirror-view probes DOM geometry APIs jsdom doesn't implement.
beforeAll(() => {
  const rect = {
    top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0, x: 0, y: 0,
    toJSON: () => ({}),
  } as DOMRect;
  Range.prototype.getBoundingClientRect = () => rect;
  Range.prototype.getClientRects = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  document.elementFromPoint = () => null;
});

const INVITATION = "Add a description: what needs doing and why.";
const STORED_EMPTY_DOC = JSON.stringify({ type: "doc", content: [] });

async function placeholderLine(container: HTMLElement) {
  return waitFor(() => {
    const line = container.querySelector<HTMLElement>(".tiptap-editor p.is-editor-empty");
    expect(line).not.toBeNull();
    return line as HTMLElement;
  });
}

describe("RichTextEditorImpl — an empty content", () => {
  it.each([
    ["an empty string", ""],
    ["a stored document with no blocks", STORED_EMPTY_DOC],
  ])("draws the placeholder for %s", async (_name, content) => {
    const { container } = renderWithProviders(
      <RichTextEditor content={content} onChange={() => {}} placeholder={INVITATION} />,
    );
    expect(await placeholderLine(container)).toHaveAttribute("data-placeholder", INVITATION);
  });

  it("reports nothing as changed on mount, on focus or on leaving it untouched", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = renderWithProviders(
      <>
        <RichTextEditor content="" onChange={onChange} placeholder={INVITATION} />
        <button type="button">elsewhere</button>
      </>,
    );
    await user.click(await placeholderLine(container));
    await user.tab();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("draws the placeholder again when the content is emptied from outside, without an edit", async () => {
    const onChange = vi.fn();
    const utils = renderWithProviders(
      <RichTextEditor content="Written" onChange={onChange} placeholder={INVITATION} />,
    );
    await waitFor(() => expect(utils.container.textContent).toContain("Written"));
    utils.rerender(<RichTextEditor content="" onChange={onChange} placeholder={INVITATION} />);
    expect(await placeholderLine(utils.container)).toHaveAttribute("data-placeholder", INVITATION);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("still emits the person's first keystroke as an edit", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = renderWithProviders(
      <RichTextEditor content="" onChange={onChange} placeholder={INVITATION} />,
    );
    await user.click(await placeholderLine(container));
    await user.keyboard("A");
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.lastCall?.[0]).toContain('"text":"A"');
  });
});
