// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useWorkspaceConfig } from "@/features/agents/hooks/useWorkspaceConfig";
import { useWorkspaceAdmin } from "@/hooks/useWorkspaceAdmin";

// Mirrors the backend skills write gate. Only the workspace policy can widen
// a member's access, so a policy that is loading, unreadable or unrecognised
// leaves members read-only. Admins and owners never depend on it.
export function useCanWriteSkills(slug: string) {
  const { isAdmin, role, isLoading: roleLoading } = useWorkspaceAdmin(slug);
  const configQuery = useWorkspaceConfig(slug);

  const isLoading = roleLoading || configQuery.isLoading;
  const memberMayWrite =
    role === "member" && configQuery.data?.skills_policy === "trusted_team";

  return {
    canWriteSkills: !isLoading && (isAdmin || memberMayWrite),
    isLoading,
  };
}
