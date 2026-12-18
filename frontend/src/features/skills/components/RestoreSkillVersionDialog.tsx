// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

// Mirrors the backend's bound on a change reason.
const REASON_MAX_LENGTH = 1024;

interface RestoreSkillVersionDialogProps {
  version: number;
  isPending: boolean;
  errorMessage: string | null;
  /** `reason` is undefined when the field was left blank. */
  onConfirm: (reason: string | undefined) => void;
  onClose: () => void;
}

/** Confirmation for republishing an older version's content. Mounted per
 * attempt by its owner, so every opening starts with an empty reason. */
export function RestoreSkillVersionDialog({
  version,
  isPending,
  errorMessage,
  onConfirm,
  onClose,
}: RestoreSkillVersionDialogProps) {
  const { t } = useTranslation();
  const [reason, setReason] = useState("");
  const reasonId = useId();
  const descriptionId = useId();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    // An empty string would be stored as a reason; blank means none.
    onConfirm(reason.trim() || undefined);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={descriptionId}>
        <DialogHeader>
          <DialogTitle>
            {t("skills.history.restore.title", { version })}
          </DialogTitle>
          <DialogDescription id={descriptionId}>
            {t("skills.history.restore.description", { version })}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <label htmlFor={reasonId} className="text-body font-medium">
              {t("skills.history.restore.reasonLabel")}
            </label>
            <Textarea
              id={reasonId}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={REASON_MAX_LENGTH}
              rows={3}
            />
          </div>
          {errorMessage && (
            <p role="alert" className="text-body text-destructive">
              {errorMessage}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={isPending}>
              {t("skills.history.restore.confirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
