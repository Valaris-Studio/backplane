// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { mcpConnectionKeys } from "@/lib/query-keys";
import type {
  McpConnection,
  McpConnectionChange,
  McpConnectionWorkspaceAccess,
  McpGrantableWorkspace,
} from "@/types/mcp-connection";

const CONNECTIONS = "/me/mcp-connections";

// A server older than several-workspace connections sends only the primary
// workspace's fields; read as that one workspace with its explicit boards.
export function connectionWorkspaces(connection: McpConnection): McpConnectionWorkspaceAccess[] {
  return (
    connection.workspaces ?? [
      {
        ...connection.workspace,
        all_boards: false,
        boards: connection.boards,
        can_write: connection.can_write_notes,
      },
    ]
  );
}

// There is no websocket event for these: pass refetchInterval only while a
// person is actively waiting on a change, and rely on invalidation elsewhere.
export function useMcpConnections({
  enabled = true,
  refetchInterval = false,
}: {
  enabled?: boolean;
  refetchInterval?: UseQueryOptions<McpConnection[]>["refetchInterval"];
} = {}) {
  return useQuery({
    queryKey: mcpConnectionKeys.all,
    queryFn: async () => {
      const { data } = await api.get<McpConnection[]>(CONNECTIONS);
      return data;
    },
    enabled,
    refetchInterval,
    retry: false,
  });
}

// Every workspace the person may grant to a connection, with all its boards.
export function useMcpConnectionChoices() {
  return useQuery({
    queryKey: mcpConnectionKeys.choices,
    queryFn: async () => {
      const { data } = await api.get<McpGrantableWorkspace[]>(`${CONNECTIONS}/choices`);
      return data;
    },
    retry: false,
  });
}

export function useRevokeMcpConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (connectionId: string) => {
      await api.delete(`${CONNECTIONS}/${connectionId}`);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: mcpConnectionKeys.all }),
  });
}

export function useUpdateMcpConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ connectionId, change }: { connectionId: string; change: McpConnectionChange }) => {
      const { data } = await api.patch<McpConnection>(`${CONNECTIONS}/${connectionId}`, change);
      return data;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<McpConnection[]>(mcpConnectionKeys.all, (connections) =>
        connections?.map((connection) => (connection.id === updated.id ? updated : connection)),
      );
    },
    // A rejection can mean the connection changed underneath (revoked, gone),
    // so the list is re-read either way.
    onSettled: () => queryClient.invalidateQueries({ queryKey: mcpConnectionKeys.all }),
  });
}
