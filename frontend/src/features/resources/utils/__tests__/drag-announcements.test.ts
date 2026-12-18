// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterAll, describe, expect, it } from "vitest";
import i18n from "@/i18n/config";
import { resourceDragAccessibility } from "../drag-announcements";

// dnd-kit speaks English by default and tells keyboard users to press Space, which the
// resource list does not support (moves by keyboard go through "Move to..."). Ruling 29.9.
const resource = { id: "r1", name: "spec.pdf" };
const folders = new Map([["f1", "Designs"]]);

function build() {
  return resourceDragAccessibility(i18n.t.bind(i18n), (id) => (id === null ? null : folders.get(id) ?? null));
}

function active() {
  return { id: "r1", data: { current: { resource } } } as never;
}

function over(folderId: string | null) {
  return { id: `drop-${folderId ?? "root"}`, data: { current: { folderId } } } as never;
}

afterAll(async () => {
  await i18n.changeLanguage("en");
});

describe("resource drag accessibility copy", () => {
  it("states the real way to move with a keyboard, in the reader's language", async () => {
    await i18n.changeLanguage("es");
    expect(build().screenReaderInstructions.draggable).toBe(
      "Para mover este elemento a una carpeta, arrástralo con el puntero. Con el teclado, usa Mover a... en sus acciones.",
    );
    await i18n.changeLanguage("en");
    expect(build().screenReaderInstructions.draggable).not.toMatch(/space bar/i);
  });

  it("announces pick-up, the folder under it, the drop and a cancel by name", async () => {
    await i18n.changeLanguage("en");
    const { announcements } = build();
    expect(announcements.onDragStart({ active: active() })).toBe("Picked up spec.pdf.");
    expect(announcements.onDragOver({ active: active(), over: over("f1") })).toBe("spec.pdf is over Designs.");
    expect(announcements.onDragOver({ active: active(), over: null })).toBeUndefined();
    expect(announcements.onDragEnd({ active: active(), over: over("f1") })).toBe("spec.pdf was dropped in Designs.");
    expect(announcements.onDragEnd({ active: active(), over: over(null) })).toBe("spec.pdf was dropped in Home.");
    expect(announcements.onDragEnd({ active: active(), over: null })).toBe("spec.pdf was dropped outside a folder. It did not move.");
    expect(announcements.onDragCancel({ active: active(), over: null })).toBe("Moving spec.pdf was cancelled.");
  });

  it("speaks Brazilian Portuguese too", async () => {
    await i18n.changeLanguage("pt-BR");
    expect(build().announcements.onDragStart({ active: active() })).toBe("Você pegou spec.pdf.");
  });
});
