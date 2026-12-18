// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from "vitest";
import type { Active, Over } from "@dnd-kit/core";
import i18n from "@/i18n/config";
import { boardDragAccessibility } from "../drag-announcements";

const COLUMN_NAMES: Record<string, string> = { "col-todo": "Por hacer", "col-done": "Hecho" };
const columnName = (id: string) => COLUMN_NAMES[id] ?? null;

function active(data: Record<string, unknown>): Active {
  return { id: "x", data: { current: data }, rect: { current: { initial: null, translated: null } } } as unknown as Active;
}
function over(id: string, data: Record<string, unknown> = {}): Over {
  return { id, data: { current: data }, rect: {}, disabled: false } as unknown as Over;
}

const CARD = { type: "card", id: "card-1", title: "Arreglar la ingesta", column_id: "col-todo" };
const COLUMN = { type: "column-reorder", column: { id: "col-todo", name: "Por hacer" } };

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("boardDragAccessibility", () => {
  it("speaks the product's language, never dnd-kit's English", async () => {
    await i18n.changeLanguage("es");
    const { screenReaderInstructions, announcements } = boardDragAccessibility(i18n.t, columnName);
    expect(screenReaderInstructions.draggable).toMatch(/Mover a…/);
    expect(screenReaderInstructions.draggable).not.toMatch(/space bar/i);
    expect(announcements.onDragStart({ active: active(CARD) })).toBe("Tomaste Arreglar la ingesta.");
    expect(announcements.onDragOver({ active: active(CARD), over: over("col-done", { type: "column" }) })).toBe(
      "Arreglar la ingesta está sobre Hecho.",
    );
    expect(announcements.onDragEnd({ active: active(CARD), over: over("col-done", { type: "column" }) })).toBe(
      "Soltaste Arreglar la ingesta en Hecho.",
    );
    expect(announcements.onDragCancel({ active: active(CARD), over: null })).toBe("Se canceló el movimiento de Arreglar la ingesta.");
  });

  it("names the column a card is over when the pointer is over another card", () => {
    const { announcements } = boardDragAccessibility(i18n.t, columnName);
    const otherCard = { type: "card", id: "card-2", title: "Otra", column_id: "col-done" };
    expect(announcements.onDragOver({ active: active(CARD), over: over("card-2", otherCard) })).toBe(
      "Arreglar la ingesta is over Hecho.",
    );
  });

  it("names a dragged column by its name, and a drop outside any column as no move", () => {
    const { announcements } = boardDragAccessibility(i18n.t, columnName);
    expect(announcements.onDragStart({ active: active(COLUMN) })).toBe("Picked up Por hacer.");
    expect(announcements.onDragEnd({ active: active(CARD), over: null })).toBe(
      "Dropped Arreglar la ingesta outside a column. It did not move.",
    );
  });

  it("reads a table row's card, which carries no type", () => {
    const { announcements } = boardDragAccessibility(i18n.t, columnName);
    const row = { id: "card-1", title: "Arreglar la ingesta", column_id: "col-todo" };
    expect(announcements.onDragEnd({ active: active(row), over: over("col-done") })).toBe(
      "Dropped Arreglar la ingesta in Hecho.",
    );
  });
});
