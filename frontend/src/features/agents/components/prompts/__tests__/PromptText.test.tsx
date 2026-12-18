// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import { PromptText } from "../PromptText";

describe("PromptText", () => {
  it("reads the prompt in the prose voice and keeps template actions in the code stack", () => {
    const { container } = renderWithProviders(
      <PromptText content={"Review card {{.CardID}} before {{index .ContextSources \"notes\"}}."} />,
    );
    expect(container.querySelector(".font-prose")).not.toBeNull();
    expect(screen.getByText("{{.CardID}}").tagName).toBe("CODE");
    expect(screen.getByText('{{index .ContextSources "notes"}}').tagName).toBe("CODE");
  });

  it("keeps a fenced block whole, in the code stack, template actions included", () => {
    const content = "Run this:\n```\nmake test {{.Branch}}\n```\nThen report.";
    const { container } = renderWithProviders(<PromptText content={content} />);
    const block = container.querySelector("pre");
    expect(block).not.toBeNull();
    expect(block).toHaveTextContent("make test {{.Branch}}");
  });

  it("marks inline backtick code as code", () => {
    renderWithProviders(<PromptText content={"Use `git status` first."} />);
    expect(screen.getByText("`git status`").tagName).toBe("CODE");
  });

  it("never changes a character of what the person wrote", () => {
    const content = "Line one {{.A}}\n\n  indented `x`\n```js\nconst y = 1;\n```\nend";
    const { container } = renderWithProviders(<PromptText content={content} />);
    expect(container.textContent).toBe(content);
  });
});
