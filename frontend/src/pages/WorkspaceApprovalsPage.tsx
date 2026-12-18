// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ApprovalList } from "@/features/approvals/components/ApprovalList";
import { ApprovalDecideDialog } from "@/features/approvals/components/ApprovalDecideDialog";
import { useApproval } from "@/features/approvals/hooks/useApprovals";
import { useCanWriteSkills } from "@/features/skills/hooks/use-can-write-skills";

export function WorkspaceApprovalsPage() {
  const { slug = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const approvalId = params.get("approval");
  function close() {
    const next = new URLSearchParams(params);
    next.delete("approval");
    setParams(next, { replace: true });
  }
  return (
    <>
      <ApprovalList slug={slug} />
      {approvalId && (
        <LinkedApproval
          key={approvalId}
          slug={slug}
          id={approvalId}
          close={close}
        />
      )}
    </>
  );
}

function LinkedApproval({
  slug,
  id,
  close,
}: {
  slug: string;
  id: string;
  close: () => void;
}) {
  const { t } = useTranslation();
  const approval = useApproval(slug, id);
  const rights = useCanWriteSkills(slug);
  if (approval.isPending) return null;
  if (!approval.isSuccess)
    return (
      <p role="alert" className="mt-4 text-body text-failure">
        {t("resolution.approvalUnavailable")}
      </p>
    );
  if (
    approval.data.category === "skill_publication" &&
    approval.data.status === "pending"
  ) {
    if (rights.isLoading) return null;
    if (!rights.canWriteSkills)
      return (
        <p role="status" className="mt-4 text-body text-ink-2">
          {t("approvals.skillPublication.needsRights")}
        </p>
      );
  }
  return (
    <ApprovalDecideDialog
      slug={slug}
      approval={approval.data}
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    />
  );
}
