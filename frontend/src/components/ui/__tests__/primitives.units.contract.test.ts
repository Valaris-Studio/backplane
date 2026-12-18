// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The root is 14px and one spacing step is 3.08px, so Tailwind's default
// steps compute smaller than they read (`h-9` is 27.7px, `text-sm` 12.25px).
// The shared primitives size type with the named scale (text-fine ...
// text-title, or exact pixels) and boxes with pixels or the control-height
// tokens, so what the comps call 36px is 36px.

const SRC = resolve(__dirname, "../../..");
const PRIMITIVES = [
  ...readdirSync(join(SRC, "components/ui"))
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => `components/ui/${file}`),
  ...readdirSync(join(SRC, "components/collection"))
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => `components/collection/${file}`),
  "components/layout/PageHeader.tsx",
  "components/layout/EmptyState.tsx",
  "components/layout/TabNav.tsx",
  "components/layout/RouteFallback.tsx",
  "components/ThemedToaster.tsx",
  "components/ThemeSwitcher.tsx",
  "components/LanguageSwitcher.tsx",
];

// The bounded option lists keep `max-h-64`: their own tests pin it, and a
// list height has no pixel size in the comps.
const ALLOWED = new Set(["max-h-64"]);

const DEFAULT_TYPE_STEP = /(?<![\w-])text-(?:xs|sm|base|lg|xl|[2-9]xl)(?![\w-])/g;
const REM_TYPE = /(?<![\w-])text-\[[\d.]+rem\]/g;
const DEFAULT_BOX_STEP = /(?<![\w-])(?:min-|max-)?(?:h|w|size)-(?:[1-9]\d*(?:\.\d+)?|0\.\d+)(?![\w.[\]-])/g;

function offenders(pattern: RegExp) {
  return PRIMITIVES.flatMap((file) => {
    const source = readFileSync(join(SRC, file), "utf8");
    return [...source.matchAll(pattern)]
      .map((match) => match[0])
      .filter((token) => !ALLOWED.has(token))
      .map((token) => `${file}: ${token}`);
  });
}

describe("primitives size type and boxes in real units", () => {
  it("uses the named type scale or exact pixels, never a default step", () => {
    expect(offenders(DEFAULT_TYPE_STEP)).toEqual([]);
  });

  it("never sizes type in rem fractions that hide the pixel value", () => {
    expect(offenders(REM_TYPE)).toEqual([]);
  });

  it("sizes boxes and icons in pixels or tokens, never a default spacing step", () => {
    expect(offenders(DEFAULT_BOX_STEP)).toEqual([]);
  });
});
