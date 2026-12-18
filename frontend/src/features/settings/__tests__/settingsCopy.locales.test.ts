// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import es from "@/i18n/locales/es.json";

// The product glossary does not pick between "Agregar" and "Añadir", so Spanish
// uses one verb everywhere: "Agregar".
const NAMESPACES = ["settings", "webhooks", "integrations", "gitRepos", "skills", "notifications"] as const;

function stringsMatching(node: unknown, path: string, pattern: RegExp): string[] {
  if (typeof node === "string") return pattern.test(node) ? [path] : [];
  if (node && typeof node === "object") {
    return Object.entries(node).flatMap(([key, value]) => stringsMatching(value, `${path}.${key}`, pattern));
  }
  return [];
}

describe("settings and skills copy in Spanish", () => {
  it("says Agregar, never Añadir", () => {
    const catalog = es as unknown as Record<string, unknown>;
    const offenders = NAMESPACES.flatMap((namespace) =>
      stringsMatching(catalog[namespace], namespace, /[Aa]ñad/),
    );

    expect(offenders).toEqual([]);
  });
});
