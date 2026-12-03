// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useWorkspaceAdmin } from "@/hooks/useWorkspaceAdmin";
import { useSkillSources } from "../api/use-skill-import";

const ROLES_THAT_MAY_IMPORT = ["member", "admin", "owner"];

// Mirrors the backend import gate: every role above viewer may import under
// either skills policy (an import lands as a draft). Only an explicit
// `import_enabled: false` turns it off: a backend without the sources route
// still serves the import route itself.
export function useCanImportSkills(slug: string) {
  const { role, isLoading: roleLoading } = useWorkspaceAdmin(slug);
  const sourcesQuery = useSkillSources(slug);

  const isLoading = roleLoading || sourcesQuery.isLoading;
  const importEnabled = sourcesQuery.data?.import_enabled !== false;

  return {
    canImportSkills:
      !isLoading &&
      importEnabled &&
      role !== null &&
      ROLES_THAT_MAY_IMPORT.includes(role),
    isLoading,
  };
}
