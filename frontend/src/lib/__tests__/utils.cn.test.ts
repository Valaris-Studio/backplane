// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";

const NAMED_TYPE_SIZES = [
  "text-fine",
  "text-figure",
  "text-small",
  "text-body",
  "text-row",
  "text-lead",
  "text-section",
  "text-title",
  "text-prose",
];

describe("cn and the named type scale", () => {
  it.each(NAMED_TYPE_SIZES)("keeps %s when a text color follows it", (size) => {
    expect(cn(size, "text-muted-foreground")).toBe(`${size} text-muted-foreground`);
    expect(cn(size, "text-foreground")).toBe(`${size} text-foreground`);
  });

  it("keeps a named size when a state ink precedes it", () => {
    expect(cn("text-failure", "text-small")).toBe("text-failure text-small");
  });

  it("lets a later size replace an earlier one, named or default", () => {
    expect(cn("text-body", "text-title")).toBe("text-title");
    expect(cn("text-sm", "text-row")).toBe("text-row");
    expect(cn("text-lead", "text-[13px]")).toBe("text-[13px]");
  });

  it("still lets a later text color replace an earlier one", () => {
    expect(cn("text-foreground", "text-muted-foreground")).toBe("text-muted-foreground");
  });
});
