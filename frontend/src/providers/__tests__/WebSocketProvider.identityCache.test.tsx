// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useCachedCurrentUser } from "@/features/notifications/api/use-current-user";
import { ApiError } from "@/lib/api-error";
import { meKeys, workspaceKeys } from "@/lib/query-keys";
import { WebSocketProvider } from "../WebSocketProvider";

const sockets: Array<{ slug: string; disconnected: boolean }> = [];

vi.mock("@/lib/websocket", () => {
  class MockWebSocketService {
    record: { slug: string; disconnected: boolean };
    constructor(_baseURL: string, slug: string) {
      this.record = { slug, disconnected: false };
      sockets.push(this.record);
    }
    connect = vi.fn();
    disconnect = vi.fn(() => {
      this.record.disconnected = true;
    });
    subscribe = vi.fn(() => () => {});
    onStatusChange = vi.fn(() => () => {});
    onSubscriptionDenied = vi.fn(() => () => {});
  }
  return { WebSocketService: MockWebSocketService };
});

// Components keyed on the person build their own query during the render the
// identity change causes, exactly like the decisions badge and the global
// entry's lists do.
function KeyedOnIdentity({ name }: { name: string }) {
  const me = useCachedCurrentUser();
  useQuery({ queryKey: ["keyed-on-identity", name, me?.id ?? ""], queryFn: () => name, enabled: false });
  return null;
}

function renderProvider(path: string, client: QueryClient) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <WebSocketProvider>
          <KeyedOnIdentity name="badge" />
          <KeyedOnIdentity name="list" />
        </WebSocketProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function person(id: string) {
  return { id, name: id, email: `${id}@example.test`, avatar_url: null };
}

function workspace(slug: string) {
  return { id: `w-${slug}`, slug, name: slug, created_by: "u", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" };
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  sockets.length = 0;
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe("WebSocketProvider and the identity cache", () => {
  it("does not update itself while another component renders and builds its own query", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderProvider("/", client);

    act(() => {
      client.setQueryData(meKeys.me(), person("ana"));
    });

    const renderPhaseUpdates = consoleError.mock.calls.filter((args: unknown[]) =>
      String(args[0]).includes("Cannot update a component"),
    );
    expect(renderPhaseUpdates).toEqual([]);
  });

  it("opens no socket while the workspace gate has not resolved the address, and opens it once it does", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(meKeys.me(), person("ana"));
    // What the workspace gate leaves in the cache while its request is in flight.
    client.getQueryCache().build(client, { queryKey: workspaceKeys.bySlug("ghost") });
    renderProvider("/ghost", client);
    expect(sockets).toEqual([]);

    act(() => {
      client.setQueryData(workspaceKeys.bySlug("ghost"), null);
    });
    expect(sockets).toEqual([]);

    act(() => {
      client.setQueryData(workspaceKeys.bySlug("ghost"), workspace("ghost"));
    });
    expect(sockets).toEqual([{ slug: "ghost", disconnected: false }]);
  });

  it("does not gate a route with no workspace gate above it", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(meKeys.me(), person("ana"));
    renderProvider("/acme/notes", client);
    expect(sockets).toEqual([{ slug: "acme", disconnected: false }]);
  });

  // A workspace that resolved once keeps its socket when access is revoked:
  // reconnecting is how the layout learns the person may have it back.
  it("keeps the socket of a workspace that resolved once when it becomes unavailable", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(meKeys.me(), person("ana"));
    client.setQueryData(workspaceKeys.bySlug("acme"), workspace("acme"));
    renderProvider("/acme/notes", client);
    act(() => {
      client.setQueryData(workspaceKeys.bySlug("acme"), null);
    });
    expect(sockets).toEqual([{ slug: "acme", disconnected: false }]);
  });

  it("still retires the socket and opens a new one when the person changes, and closes it on a 401", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(meKeys.me(), person("ana"));
    client.setQueryData(workspaceKeys.bySlug("acme"), workspace("acme"));
    renderProvider("/acme/boards", client);
    expect(sockets).toEqual([{ slug: "acme", disconnected: false }]);

    act(() => {
      client.setQueryData(meKeys.me(), person("bea"));
    });
    expect(sockets).toEqual([
      { slug: "acme", disconnected: true },
      { slug: "acme", disconnected: false },
    ]);

    act(() => {
      const query = client.getQueryCache().find({ queryKey: meKeys.me() })!;
      query.setState({ status: "error", error: new ApiError("Unauthorized", 401), data: undefined });
    });
    expect(sockets.at(-1)).toEqual({ slug: "acme", disconnected: true });
    expect(sockets).toHaveLength(2);
  });
});
