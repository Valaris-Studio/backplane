// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { workspaceConfigKeys } from "@/lib/query-keys";
import { fetchWorkspaceConfig } from "../api/pipelineConfig";
import type { PipelineConfig, StageConfig } from "../api/pipelineConfig";

// Roles carry no color: in this product color means state, and a role is configuration.
export function usePipelineConfig(slug: string) {
  const query = useQuery({
    queryKey: workspaceConfigKeys.byWorkspace(slug),
    queryFn: () => fetchWorkspaceConfig(slug),
    staleTime: 5 * 60 * 1000,
    enabled: !!slug,
  });

  const pipelineConfig = query.data?.pipeline_config ?? null;

  const roles = useMemo(
    () => pipelineConfig?.stages.map((s) => s.role) ?? [],
    [pipelineConfig],
  );

  const stagesByRole = useMemo(() => {
    const map: Record<string, StageConfig> = {};
    for (const stage of pipelineConfig?.stages ?? []) {
      map[stage.role] = stage;
    }
    return map;
  }, [pipelineConfig]);

  return {
    ...query,
    pipelineConfig,
    roles,
    stagesByRole,
  };
}

export type { PipelineConfig, StageConfig };
