// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { Textarea } from "@/components/ui/textarea";
import { RichTextRenderer } from "@/components/shared/RichTextRenderer";
import { formatExactDateTime } from "@/lib/format";
import { isApiError } from "@/lib/api-error";
import { memberKeys, workspaceConfigKeys } from "@/lib/query-keys";
import { useDecideApproval } from "../hooks/useApprovals";
import type { Approval } from "@/types/approval";

interface ApprovalDecideDialogProps {
  slug: string;
  approval: Approval | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ApprovalDecideDialog({
  slug,
  approval,
  open,
  onOpenChange,
}: ApprovalDecideDialogProps) {
  const { t } = useTranslation();
  const [reason, setReason] = useState("");
  const queryClient = useQueryClient();
  const decide = useDecideApproval(slug);

  const rawDetails = approval?.action_payload?.details;
  const approvalDetails = typeof rawDetails === "string" ? rawDetails : "";

  // Decided approvals open read-only: the request + the decision that was made,
  // with no action buttons. Only `pending` is actionable.
  const isDecided = !!approval && approval.status !== "pending";

  function handleDecide(decision: "approved" | "rejected") {
    if (!approval) return;
    decide.mutate(
      { approvalId: approval.id, decision, reason },
      {
        onSuccess: () => {
          setReason("");
          onOpenChange(false);
        },
        onError: (error) => {
          // The skills policy or the caller's role changed while the inbox
          // was open; refetching both lets the row explain who can decide.
          if (
            approval.category === "skill_publication" &&
            isApiError(error) &&
            error.status === 403
          ) {
            toast.error(t("approvals.skillPublication.noLongerAllowed"));
            queryClient.invalidateQueries({
              queryKey: workspaceConfigKeys.byWorkspace(slug),
            });
            queryClient.invalidateQueries({ queryKey: memberKeys.list(slug) });
            onOpenChange(false);
          }
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isDecided
              ? t("approvals.decideDialog.viewTitle")
              : t("approvals.decideDialog.title")}
          </DialogTitle>
        </DialogHeader>

        {approval ? (
          <RichTextRenderer
            content={approval.action_description}
            className="text-muted-foreground"
          />
        ) : null}

        {approvalDetails ? (
          <div className="space-y-1">
            <p className="text-body font-semibold text-foreground">
              {t("approvals.decideDialog.details")}
            </p>
            <RichTextRenderer
              content={approvalDetails}
              className="text-muted-foreground"
            />
          </div>
        ) : null}

        {isDecided && approval ? (
          <>
            <div className="space-y-1 rounded-[var(--radius-md)] border border-border/60 bg-muted/30 p-3">
              <p className="text-body font-semibold text-foreground">
                {t("approvals.decideDialog.decision")}
              </p>
              <p className="text-small text-ink-2">
                {t(`approvals.status.${approval.status}`)}
                {approval.decided_by_name
                  ? ` · ${t("approvals.decideDialog.decidedBy", { name: approval.decided_by_name })}`
                  : ""}
                {approval.decided_at ? (
                  <>
                    {" · "}
                    <time dateTime={approval.decided_at}>{formatExactDateTime(approval.decided_at, { seconds: true })}</time>
                  </>
                ) : null}
              </p>
              {approval.decision_reason ? (
                <RichTextRenderer
                  content={approval.decision_reason}
                  className="text-muted-foreground"
                />
              ) : null}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {t("common.close")}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <div className="space-y-2">
              <label
                htmlFor="approval-reason"
                className="text-body font-semibold text-foreground"
              >
                {t("approvals.decideDialog.reason")}
              </label>
              <Textarea
                id="approval-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("approvals.decideDialog.reasonPlaceholder")}
                rows={3}
              />
            </div>

            <DialogFooter>
              <RichTooltip i18nKey="approvals.decide.reject">
                <Button
                  variant="destructive"
                  onClick={() => handleDecide("rejected")}
                  disabled={decide.isPending}
                >
                  {t("approvals.actions.reject")}
                </Button>
              </RichTooltip>
              <RichTooltip i18nKey="approvals.decide.approve">
                <Button
                  onClick={() => handleDecide("approved")}
                  disabled={decide.isPending}
                >
                  {t("approvals.actions.approve")}
                </Button>
              </RichTooltip>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
