// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { type ReactNode } from "react";
import { describe, it, expect, vi } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { server, http, HttpResponse } from "@/test/msw-server";
import type { DragEndEvent } from "@dnd-kit/core";
import type { BoardDetail, Card } from "@/types/kanban";
import { isApiError } from "@/lib/api-error";
import { useKanbanDnd } from "../use-kanban-dnd";

const SLUG = "acme";
const BOARD_ID = "board-1";
const CARD_MOVE_URL = `/api/workspaces/${SLUG}/boards/${BOARD_ID}/cards/:cardId/move`;

const CARD: Card = {
  id: "card-1",
  title: "card-1",
  description: "",
  card_type: "task",
  priority: "medium",
  position: 1024,
  column_id: "col-1",
  participants: [],
  due_date: null,
  status: null,
  labels: null,
  created_at: "2026-04-01T00:00:00Z",
  updated_at: "2026-04-01T00:00:00Z",
};

const BOARD = {
  id: BOARD_ID,
  slug: "board-one",
  name: "Board One",
  description: "",
  tags: [],
  workspace_id: "ws-1",
  created_at: "2026-04-01T00:00:00Z",
  updated_at: "2026-04-01T00:00:00Z",
  columns: [
    { id: "col-1", name: "To do", position: 1024, board_id: BOARD_ID, column_type: "backlog", cards: [CARD], created_at: "", updated_at: "" },
    { id: "col-2", name: "Done", position: 2048, board_id: BOARD_ID, column_type: "done", cards: [], created_at: "", updated_at: "" },
  ],
} as BoardDetail;

function dropOnDone(): DragEndEvent {
  return {
    activatorEvent: new MouseEvent("mousedown"),
    active: {
      id: CARD.id,
      data: { current: { ...CARD } },
      rect: { current: { initial: null, translated: { left: 10, top: 20, width: 200, height: 80 } } },
    },
    collisions: null,
    delta: { x: 0, y: 0 },
    over: { id: "col-2", data: { current: { type: "column" } }, rect: {}, disabled: false },
  } as unknown as DragEndEvent;
}

function renderDnd(onCardMoved = vi.fn(), onCardMoveRefused = vi.fn()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(
    () => useKanbanDnd(SLUG, BOARD_ID, BOARD, { onCardMoved, onCardMoveRefused }),
    { wrapper },
  );
  return { result, onCardMoved, onCardMoveRefused };
}

describe("useKanbanDnd: a drop is reported only once the server answers", () => {
  it("reports the move after the server accepts it", async () => {
    server.use(http.patch(CARD_MOVE_URL, () => HttpResponse.json({ ...CARD, column_id: "col-2" })));
    const { result, onCardMoved, onCardMoveRefused } = renderDnd();

    act(() => result.current.handleDragEnd(dropOnDone()));
    expect(onCardMoved).not.toHaveBeenCalled();

    await waitFor(() => expect(onCardMoved).toHaveBeenCalledTimes(1));
    expect(onCardMoved).toHaveBeenCalledWith(
      expect.objectContaining({ id: CARD.id }),
      "col-2",
      expect.objectContaining({ left: 10, top: 20 }),
    );
    expect(onCardMoveRefused).not.toHaveBeenCalled();
  });

  it("reports a refusal with the server's reason, and never a move", async () => {
    server.use(
      http.patch(CARD_MOVE_URL, () =>
        HttpResponse.json(
          { detail: "Completion acceptance is required before Done", error_code: "completion_acceptance_required" },
          { status: 409 },
        ),
      ),
    );
    const { result, onCardMoved, onCardMoveRefused } = renderDnd();

    act(() => result.current.handleDragEnd(dropOnDone()));

    await waitFor(() => expect(onCardMoveRefused).toHaveBeenCalledTimes(1));
    const [card, targetColumnId, error] = onCardMoveRefused.mock.calls[0]!;
    expect(card).toEqual(expect.objectContaining({ id: CARD.id }));
    expect(targetColumnId).toBe("col-2");
    expect(isApiError(error) && error.errorCode).toBe("completion_acceptance_required");
    expect(onCardMoved).not.toHaveBeenCalled();
  });
});
