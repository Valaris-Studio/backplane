// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sourceRoot = resolve(process.cwd(), "src");

// The named sizes from ENCARGO §19. A letter right after one means two classes were glued
// together ("text-bodytext-failure"), and Tailwind then drops both.
const GLUED_NAMED_SIZE = /\btext-(?:title|section|lead|row|body|small|figure|fine|prose)[a-z][\w:/.[\]-]*/g;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return ["locales", "__tests__"].includes(entry.name) ? [] : sourceFiles(path);
    return [".ts", ".tsx", ".css"].includes(extname(entry.name)) ? [path] : [];
  });
}

function gluedClasses(): string[] {
  return sourceFiles(sourceRoot).flatMap((path) =>
    readFileSync(path, "utf8")
      .split("\n")
      .flatMap((line, index) =>
        [...line.matchAll(GLUED_NAMED_SIZE)].map((match) => `${relative(sourceRoot, path)}:${index + 1} ${match[0]}`),
      ),
  );
}

describe("named type size classes", () => {
  it("are never glued to the class that follows them", () => {
    expect(gluedClasses()).toEqual([]);
  });

  it("would catch a glued pair", () => {
    expect("text-bodytext-failure text-small font-bold".match(GLUED_NAMED_SIZE)).toEqual(["text-bodytext-failure"]);
  });
});
