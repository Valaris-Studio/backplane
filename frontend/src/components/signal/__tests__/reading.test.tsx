// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from "node:fs";
import path from "node:path";
import { createRef } from "react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { renderWithProviders, waitFor } from "@/test/test-utils";
import { RichTextRenderer } from "@/components/shared/RichTextRenderer";
import RichTextEditor from "@/components/shared/RichTextEditorImpl";
import { Prose, ReadingPage } from "@/components/signal";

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

describe("ReadingPage", () => {
  // The layout follows the width ReadingPage is given (a page, a sheet, a panel), not the viewport.
  const BESIDE = "@min-[880px]/reading:grid-cols-[minmax(0,700px)_minmax(210px,300px)]";

  function layoutOf(container: HTMLElement) {
    const readingContainer = container.firstElementChild as HTMLElement;
    return { readingContainer, grid: readingContainer.firstElementChild as HTMLElement };
  }

  function classesIn(root: Element) {
    return [root, ...root.querySelectorAll("*")].flatMap((element) => [...element.classList]);
  }

  it("sets the text on the paper surface as an article", () => {
    render(
      <ReadingPage>
        <h1>Deployment evidence</h1>
      </ReadingPage>,
    );

    const paper = screen.getByRole("article");
    expect(paper.className).toContain("bg-paper");
    expect(within(paper).getByRole("heading", { name: "Deployment evidence" })).toBeInTheDocument();
  });

  it("is its own size container, so it lays out by the width it is given", () => {
    const { container } = render(
      <ReadingPage margin={<p>facts</p>}>
        <p>Body</p>
      </ReadingPage>,
    );

    const { readingContainer } = layoutOf(container);
    expect(readingContainer).toHaveClass("@container/reading");
    expect(classesIn(readingContainer).filter((name) => /^(sm|md|lg|xl|2xl):/.test(name))).toEqual([]);
  });

  it("puts the facts in a labelled margin column beside the paper when the container has room", () => {
    const { container } = render(
      <ReadingPage margin={<p>3 linked resources</p>} marginLabel="About this note">
        <p>Body</p>
      </ReadingPage>,
    );

    const margin = screen.getByRole("complementary", { name: "About this note" });
    expect(margin).toHaveTextContent("3 linked resources");
    expect(layoutOf(container).grid).toHaveClass(BESIDE);
    expect(margin).toHaveClass("@min-[880px]/reading:sticky");
  });

  it("stacks the margin under the text when the container is narrower", () => {
    const { container } = render(
      <ReadingPage margin={<p>facts</p>}>
        <p>Body</p>
      </ReadingPage>,
    );

    expect(layoutOf(container).grid.className).toMatch(/(^|\s)grid-cols-\[minmax\(0,700px\)\](\s|$)/);
    expect(screen.getByRole("complementary")).not.toHaveClass("sticky");
  });

  it("gives the paper the comp's padding only when the container can hold it", () => {
    render(
      <ReadingPage>
        <p>Body</p>
      </ReadingPage>,
    );

    expect(screen.getByRole("article")).toHaveClass(
      "px-[20px]",
      "@min-[560px]/reading:px-[40px]",
      "@min-[760px]/reading:px-[56px]",
    );
  });

  it("renders a single column and no margin when there are no facts", () => {
    const { container } = render(
      <ReadingPage>
        <p>Body</p>
      </ReadingPage>,
    );

    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(layoutOf(container).grid).not.toHaveClass(BESIDE);
  });

  it("merges a caller className on the layout grid", () => {
    const { container } = render(
      <ReadingPage className="py-9">
        <p>Body</p>
      </ReadingPage>,
    );

    expect(layoutOf(container).grid).toHaveClass("py-9");
  });
});


// Vitest runs with css: false, so the stylesheet is applied by hand after the app's global reset
// (Tailwind preflight strips list markers and padding from every ul and ol).
function applyProseStylesAfterGlobalReset() {
  const styles = document.createElement("style");
  styles.setAttribute("data-test-prose-styles", "");
  styles.textContent = [
    // Longhands, and the nested selectors spelled out: jsdom neither expands the list-style
    // shorthand nor ranks its own nested-list defaults below author styles as browsers do.
    ":is(ol, ul, menu), :is(ol, ul) :is(ol, ul), :is(ol, ul) :is(ol, ul) :is(ol, ul) { list-style-type: none; margin: 0; padding: 0; }",
    readFileSync(path.resolve(__dirname, "../prose.css"), "utf8"),
  ].join("\n");
  document.head.appendChild(styles);
}

function markerOf(list: Element | null) {
  if (!list) throw new Error("list missing");
  return getComputedStyle(list).listStyleType;
}

describe("Prose list markers", () => {
  afterEach(() => document.head.querySelector("[data-test-prose-styles]")?.remove());

  it("restores bullets and numbers at every level of nesting", () => {
    applyProseStylesAfterGlobalReset();
    const { container } = render(
      <Prose>
        <ul data-level="1">
          <li>
            one
            <ul data-level="2">
              <li>
                two
                <ul data-level="3">
                  <li>three</li>
                </ul>
              </li>
            </ul>
          </li>
        </ul>
        <ol data-level="1">
          <li>
            one
            <ol data-level="2">
              <li>
                two
                <ol data-level="3">
                  <li>three</li>
                </ol>
              </li>
            </ol>
          </li>
        </ol>
      </Prose>,
    );

    const markers = (tag: string) =>
      ["1", "2", "3"].map((level) => markerOf(container.querySelector(`${tag}[data-level="${level}"]`)));
    expect(markers("ul")).toEqual(["disc", "circle", "square"]);
    expect(markers("ol")).toEqual(["decimal", "lower-alpha", "lower-roman"]);
    expect(getComputedStyle(container.querySelector('ul[data-level="1"]') as Element).paddingLeft).not.toBe("0px");
  });

  it("keeps the renderer's task list free of bullets, with its checkboxes, even inside a bulleted list", async () => {
    applyProseStylesAfterGlobalReset();
    const taskItem = (text: string, checked: boolean) => ({
      type: "taskItem",
      attrs: { checked },
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    });
    const content = JSON.stringify({
      type: "doc",
      content: [
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                { type: "paragraph", content: [{ type: "text", text: "outer" }] },
                { type: "taskList", content: [taskItem("nested task", true)] },
              ],
            },
          ],
        },
        { type: "taskList", content: [taskItem("first task", false), taskItem("second task", true)] },
      ],
    });
    const { container } = renderWithProviders(
      <Prose>
        <RichTextRenderer content={content} />
      </Prose>,
    );

    await waitFor(() => expect(container.querySelectorAll('ul[data-type="taskList"]')).toHaveLength(2));
    const bulleted = container.querySelector('ul:not([data-type="taskList"])');
    expect(markerOf(bulleted)).toBe("disc");
    for (const taskList of container.querySelectorAll('ul[data-type="taskList"]')) {
      expect(markerOf(taskList)).toBe("none");
    }
    expect(container.querySelectorAll('ul[data-type="taskList"] input[type="checkbox"]')).toHaveLength(3);
  });
});

describe("Prose around the editor", () => {
  afterEach(() => document.head.querySelector("[data-test-prose-styles]")?.remove());

  it("hands the prose size down through the editor's wrappers, while its toolbar keeps the UI size", async () => {
    applyProseStylesAfterGlobalReset();
    // Stand-ins for the theme sizes and the editor shell's text-sm utility (css: false in tests).
    const sizes = document.createElement("style");
    sizes.setAttribute("data-test-prose-styles", "");
    sizes.textContent = [
      ".signal-prose { font-size: 17.5px; line-height: 27px; }",
      ".text-sm { font-size: 12.25px; line-height: 17.5px; }",
    ].join("\n");
    document.head.prepend(sizes);
    const content = JSON.stringify({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Editing in the reading voice" }] }],
    });
    const { container } = renderWithProviders(
      <Prose>
        <RichTextEditor content={content} onChange={() => {}} editable />
      </Prose>,
    );

    const surface = await waitFor(() => {
      const editable = container.querySelector(".tiptap-editor[contenteditable='true']");
      if (!editable) throw new Error("editor not mounted");
      return editable;
    });
    const prose = container.querySelector(".signal-prose") as Element;
    const toolbar = container.querySelector('[role="toolbar"]') as Element;

    expect(getComputedStyle(surface).fontSize).toBe(getComputedStyle(prose).fontSize);
    expect(getComputedStyle(surface).lineHeight).toBe(getComputedStyle(prose).lineHeight);
    expect(getComputedStyle(toolbar).fontSize).not.toBe(getComputedStyle(prose).fontSize);
    expect(getComputedStyle(toolbar).fontFamily).not.toContain("prose");
  });
});

describe("Prose", () => {
  it("applies the prose voice to what it wraps", () => {
    render(
      <Prose>
        <p>Written by a person.</p>
      </Prose>,
    );

    const prose = screen.getByText("Written by a person.").parentElement as HTMLElement;
    expect(prose).toHaveClass("signal-prose");
    expect(prose).toHaveClass("font-prose");
  });

  it("passes props and the ref through to its element", () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <Prose ref={ref} className="mt-4" data-testid="description" lang="es">
        <p>Texto</p>
      </Prose>,
    );

    expect(ref.current).toBe(screen.getByTestId("description"));
    expect(ref.current).toHaveClass("mt-4");
    expect(ref.current).toHaveClass("signal-prose");
    expect(ref.current).toHaveAttribute("lang", "es");
  });

  it("keeps the structure of the rich text the product renders", async () => {
    const document = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "What the first screen does" }] },
        { type: "paragraph", content: [{ type: "text", text: "The team chose reading first." }] },
        { type: "codeBlock", content: [{ type: "text", text: "make verify" }] },
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "one" }] }] }],
        },
      ],
    };
    const { container } = renderWithProviders(
      <Prose>
        <RichTextRenderer content={JSON.stringify(document)} />
      </Prose>,
    );

    await waitFor(() => expect(container.querySelector(".tiptap-editor")).not.toBeNull());
    const prose = container.querySelector(".signal-prose") as HTMLElement;
    await waitFor(() =>
      expect(within(prose).getByRole("heading", { level: 2, name: "What the first screen does" })).toBeInTheDocument(),
    );
    expect(within(prose).getByText("The team chose reading first.")).toBeInTheDocument();
    expect(within(prose).getByRole("listitem")).toHaveTextContent("one");
    expect(prose.querySelector("pre")).toHaveTextContent("make verify");
  });
});
