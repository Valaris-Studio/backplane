// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { isBlankNoteBody } from "../note-body";

describe("isBlankNoteBody", () => {
  it("treats an empty string, whitespace and an editor's empty paragraph as blank", () => {
    expect(isBlankNoteBody("")).toBe(true);
    expect(isBlankNoteBody("  \n ")).toBe(true);
    expect(isBlankNoteBody('{"type":"doc","content":[{"type":"paragraph"}]}')).toBe(true);
    expect(isBlankNoteBody('{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"  "}]}]}')).toBe(true);
    expect(isBlankNoteBody("<p></p>")).toBe(true);
    expect(isBlankNoteBody("<p>&nbsp;</p>")).toBe(true);
  });

  it("reads text in any of the stored formats as content", () => {
    expect(isBlankNoteBody('{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Hi"}]}]}')).toBe(false);
    expect(isBlankNoteBody("<p>Hi</p>")).toBe(false);
    expect(isBlankNoteBody("## Result\n- done")).toBe(false);
  });

  it("counts a body with only an image, a rule or an attachment as content", () => {
    expect(isBlankNoteBody('{"type":"doc","content":[{"type":"image","attrs":{"src":"/a.png"}}]}')).toBe(false);
    expect(isBlankNoteBody('{"type":"doc","content":[{"type":"horizontalRule"}]}')).toBe(false);
    expect(isBlankNoteBody('{"type":"doc","content":[{"type":"fileAttachment","attrs":{"filename":"a.pdf"}}]}')).toBe(false);
    expect(isBlankNoteBody('<p><img src="/a.png"></p>')).toBe(false);
  });

  it("never hides a body it cannot parse", () => {
    expect(isBlankNoteBody("{not json")).toBe(false);
  });
});
