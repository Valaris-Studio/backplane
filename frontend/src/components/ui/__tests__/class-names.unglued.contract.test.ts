// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Bulk replacements have glued utilities together (`text-bodytext-destructive`,
// `size-[16px]text-live`, `sm:size-[36px]sm:opacity-0`). Tailwind then sees
// one unknown class instead of two, drops both, and nothing else notices. This
// scans every source file under src/ (tests excluded) for the two shapes those
// glues take.

const SRC = resolve(__dirname, "../../..");

// A named type size with letters straight after it: `text-bodytext-…`.
const GLUED_TYPE_SIZE = /(?<![\w-])text-(?:fine|figure|small|body|row|lead|section|title|prose)[a-z]/g;
// An arbitrary value closed and followed straight by a letter: `size-[16px]text-…`.
const GLUED_ARBITRARY_VALUE = /-\[[^\]\s"'`]*\][a-zA-Z]/g;

// Legitimate text that matches a pattern, each with its reason. Empty today.
const ALLOWED: ReadonlyArray<{ file: string; match: string; why: string }> = [];

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return entry === "__tests__" ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry) && !/\.(test|spec)\.tsx?$/.test(entry) ? [path] : [];
  });
}

function offenders(pattern: RegExp) {
  return sourceFiles(SRC).flatMap((path) => {
    const file = relative(SRC, path);
    const lines = readFileSync(path, "utf8").split("\n");
    return lines.flatMap((line, index) =>
      [...line.matchAll(pattern)]
        .map((match) => match[0])
        .filter((match) => !ALLOWED.some((allowed) => allowed.file === file && allowed.match === match))
        .map((match) => `${file}:${index + 1}: ${match}`),
    );
  });
}

describe("class names are never glued together", () => {
  it("never runs a named type size into the next word", () => {
    expect(offenders(GLUED_TYPE_SIZE)).toEqual([]);
  });

  it("never runs an arbitrary value into the next class", () => {
    expect(offenders(GLUED_ARBITRARY_VALUE)).toEqual([]);
  });
});
