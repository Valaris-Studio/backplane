// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { foldForSearch, matchesSearch } from "../fold-for-search";

describe("foldForSearch", () => {
  it("ignores case and accents in every supported language", () => {
    expect(foldForSearch("Centro de Resolución")).toBe("centro de resolucion");
    expect(foldForSearch("CONFIGURAÇÕES")).toBe("configuracoes");
    expect(foldForSearch("  Señuelo ")).toBe("senuelo");
  });

  it("matches a folded query anywhere in the candidate, and everything on an empty query", () => {
    expect(matchesSearch("Centro de resolución", foldForSearch("RESOLU"))).toBe(true);
    expect(matchesSearch("Aprovações", foldForSearch("aprovacoes"))).toBe(true);
    expect(matchesSearch("Tableros", foldForSearch("notas"))).toBe(false);
    expect(matchesSearch("Tableros", "")).toBe(true);
  });
});
