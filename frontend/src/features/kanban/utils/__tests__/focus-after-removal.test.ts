// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from "vitest";
import { waitFor } from "@testing-library/react";
import { keepFocusWhenCardLeaves } from "../focus-after-removal";

function buildColumn(cardIds: string[]) {
  const column = document.createElement("section");
  column.setAttribute("data-kanban-column", "");
  for (const id of cardIds) {
    const card = document.createElement("article");
    card.setAttribute("data-card-root", "");
    card.dataset.cardId = id;
    const title = document.createElement("a");
    title.href = `?card=${id}`;
    title.setAttribute("data-card-title-link", "");
    title.textContent = id;
    const menu = document.createElement("button");
    menu.textContent = `menu ${id}`;
    card.append(title, menu);
    column.append(card);
  }
  const add = document.createElement("button");
  add.setAttribute("data-add-card", "");
  add.textContent = "Add card";
  column.append(add);
  document.body.append(column);
  return column;
}

function cardRoot(id: string) {
  return [...document.querySelectorAll<HTMLElement>("[data-card-root]")].find((el) => el.dataset.cardId === id)!;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("keepFocusWhenCardLeaves", () => {
  it("moves focus to the next card when the focused one leaves its column", async () => {
    buildColumn(["a", "b", "c"]);
    cardRoot("b").querySelector("button")!.focus();

    keepFocusWhenCardLeaves("b");
    cardRoot("b").remove();

    await waitFor(() => expect(document.activeElement).toHaveAttribute("data-card-title-link"));
    expect(document.activeElement?.textContent).toBe("c");
  });

  it("falls back to the previous card when the last one leaves", async () => {
    buildColumn(["a", "b"]);
    cardRoot("b").querySelector("button")!.focus();

    keepFocusWhenCardLeaves("b");
    cardRoot("b").remove();

    await waitFor(() => expect(document.activeElement).toHaveAttribute("data-card-title-link"));
    expect(document.activeElement?.textContent).toBe("a");
  });

  it("lands on the column's Add card when the column is left empty", async () => {
    buildColumn(["a"]);
    cardRoot("a").querySelector("button")!.focus();

    keepFocusWhenCardLeaves("a");
    cardRoot("a").remove();

    await waitFor(() => expect(document.activeElement).toHaveAttribute("data-add-card"));
  });

  it("never pulls focus back from somewhere the person moved it to", async () => {
    buildColumn(["a", "b"]);
    const elsewhere = document.createElement("input");
    document.body.append(elsewhere);

    keepFocusWhenCardLeaves("a");
    elsewhere.focus();
    cardRoot("a").remove();

    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(document.activeElement).toBe(elsewhere);
  });
});
