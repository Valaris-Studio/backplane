// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useResolvedWorkspaceSlug } from "@/features/workspaces/hooks/use-workspace-resolved";
import { workspaceKeys } from "@/lib/query-keys";
import type { Workspace } from "@/types/workspace";
import { useCachedQueryData } from "./use-cached-query-data";

// The slug the chrome may query with: resolved, and still in the cache.
// Deleting a workspace drops its cache subtree before the router leaves it;
// from that moment the chrome's counters unmount instead of rebuilding the
// removed queries and asking a deleted workspace for its data.
export function useLiveWorkspaceSlug(routeSlug: string | undefined): string | undefined {
  const resolvedSlug = useResolvedWorkspaceSlug(routeSlug);
  const workspace = useCachedQueryData<Workspace | null>(resolvedSlug ? workspaceKeys.bySlug(resolvedSlug) : null);
  return workspace ? resolvedSlug : undefined;
}
