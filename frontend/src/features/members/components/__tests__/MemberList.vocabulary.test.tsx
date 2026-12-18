// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBR from "@/i18n/locales/pt-BR.json";

// Roles are product vocabulary: each locale says them in its own words, never the stored key
// (an "admin" left between "propietario" and "miembro").
describe("member role words", () => {
  it.each([
    ["es", es.members.roles],
    ["pt-BR", ptBR.members.roles],
  ] as const)("%s names every role in its own words", (_locale, roles) => {
    for (const [key, word] of Object.entries(roles)) {
      expect(word, key).not.toBe(key);
    }
  });

  it("English keeps a word for every role", () => {
    expect(Object.keys(en.members.roles).sort()).toEqual(["admin", "member", "owner", "viewer"]);
  });
});
