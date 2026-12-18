// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import i18n from "@/i18n/config";
import { formatExactDateTime } from "@/lib/format";
import type { Note, NoteSummary } from "@/types/note";
import { NoteRow } from "../NoteRow";
import { NoteCard } from "../NoteCard";
import { NoteSignature } from "../NoteEditorMeta";

// A note's created/updated stamp is one sentence per kind of value: a relative time takes
// no preposition ("Atualizado há 3 min."), a date does ("Criado em 1 de nov."). Gluing a fixed
// "Atualizado em" to the relative formatter produced "Atualizado em há 3 min". Both values come
// from formatWhen, whose short pt-BR form abbreviates with a period.

const NOW = new Date("2026-12-11T15:00:00Z");
const summary: NoteSummary = {
  id: "n1",
  workspace_id: "ws-1",
  board_id: null,
  card_id: null,
  title: "Retro",
  preview: "",
  pinned: false,
  kind: "user_note",
  failure_class: null,
  findings: null,
  source_execution_id: null,
  created_by: "u1",
  created_at: "2026-11-01T12:00:00Z",
  updated_at: "2026-12-11T14:57:00Z",
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await i18n.changeLanguage("pt-BR");
});
afterEach(() => vi.useRealTimers());
afterAll(async () => {
  await i18n.changeLanguage("en");
});

describe("note timestamps in Brazilian Portuguese", () => {
  it("NoteRow reads a recent update as a relative time and an older creation as a date", () => {
    renderWithProviders(<NoteRow note={summary} href="/acme/notes?note=n1" authorName="Ana" onOpen={() => {}} />);

    expect(screen.getByText("Atualizado há 3 min.")).toBeInTheDocument();
    expect(screen.getByText("Criado em 1 de nov.")).toBeInTheDocument();
    expect(screen.queryByText(/em há/)).not.toBeInTheDocument();
  });

  it("NoteCard reads the update the same way", () => {
    renderWithProviders(<NoteCard note={summary} href="/acme/notes?note=n1" authorName="Ana" onOpen={() => {}} />);

    expect(screen.getByText("Atualizado há 3 min.")).toBeInTheDocument();
  });

  it("the reading view's signature uses the same sentences", () => {
    renderWithProviders(<NoteSignature note={{ ...summary, content: "" } as Note} authorName="Ana" />);

    expect(screen.getByText("Criado em 1 de nov.")).toBeInTheDocument();
    expect(screen.getByText("Atualizado há 3 min.")).toBeInTheDocument();
  });

  it.each([
    ["NoteRow", () => <NoteRow note={summary} href="/acme/notes?note=n1" authorName="Ana" onOpen={() => {}} />],
    ["NoteCard", () => <NoteCard note={summary} href="/acme/notes?note=n1" authorName="Ana" onOpen={() => {}} />],
    ["the signature", () => <NoteSignature note={{ ...summary, content: "" } as Note} authorName="Ana" />],
  ])("%s carries the exact moment on hover and for screen readers (section 27)", (_name, view) => {
    renderWithProviders(view());

    const updated = document.querySelector(`time[datetime="${summary.updated_at}"]`)!;
    expect(updated).toHaveAttribute("title", formatExactDateTime(summary.updated_at));
    expect(updated.querySelector(".sr-only")).toHaveTextContent(formatExactDateTime(summary.updated_at));
  });
});
