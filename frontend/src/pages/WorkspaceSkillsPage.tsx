// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useParams } from "react-router-dom";
import { SkillsLibrary } from "@/features/skills/components/SkillsLibrary";
import { SkillImportDialog } from "@/features/skills/components/import/SkillImportDialog";
import { useLibrarySelection } from "@/features/skills/hooks/use-library-selection";
import type { SkillImportRequest } from "@/types/skill";

export function WorkspaceSkillsPage() {
  const { slug = "" } = useParams();
  const { select } = useLibrarySelection();
  // Kept after the dialog closes: `open` alone says whether it shows, so the
  // source it opened with cannot change under its closing animation.
  const [importRequest, setImportRequest] = useState<SkillImportRequest | null>(
    null,
  );
  const [importOpen, setImportOpen] = useState(false);

  return (
    <>
      <SkillsLibrary
        onImportFrom={(request) => {
          setImportRequest(request);
          setImportOpen(true);
        }}
      />
      <SkillImportDialog
        workspaceSlug={slug}
        open={importOpen}
        onOpenChange={setImportOpen}
        initialSource={importRequest}
        onImported={(skillSlug) => select({ kind: "skill", id: skillSlug })}
      />
    </>
  );
}
