// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { platformConfigKeys } from "@/lib/query-keys";

export interface McpServerConfig {
  recommended_version: string | null;
}

// Null until known, and null for good when the instance recommends nothing or
// the request fails: callers then keep the unpinned package.
export function useRecommendedMcpVersion({ enabled }: { enabled: boolean }): string | null {
  const { data } = useQuery({
    queryKey: platformConfigKeys.mcpServer(),
    enabled,
    queryFn: async () => {
      const { data } = await api.get<McpServerConfig>("/config/mcp-server");
      return data;
    },
    // Changes only when the instance is upgraded.
    staleTime: 60 * 60 * 1000,
  });
  return data?.recommended_version ?? null;
}
