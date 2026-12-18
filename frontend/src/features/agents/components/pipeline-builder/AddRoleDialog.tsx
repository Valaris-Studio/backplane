// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  LIFECYCLE_TEMPLATE_KEYS,
  type LifecycleTemplateKey,
} from "../../utils/lifecycleTemplates";

interface AddRoleDialogProps {
  open: boolean;
  existingRoles: string[];
  onOpenChange: (open: boolean) => void;
  onSubmit: (name: string, template: LifecycleTemplateKey) => void;
}

export function AddRoleDialog({
  open,
  existingRoles,
  onOpenChange,
  onSubmit,
}: AddRoleDialogProps) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<LifecycleTemplateKey>("blank");

  // Reset when reopened.
  useEffect(() => {
    if (open) {
      setName("");
      setTemplate("blank");
    }
  }, [open]);

  const trimmed = name.trim();
  const duplicate = trimmed.length > 0 && existingRoles.includes(trimmed);
  const submitDisabled = trimmed.length === 0 || duplicate;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="lifecycle-add-role-dialog">
        <DialogHeader>
          <DialogTitle>{t("pipeline.lifecycle.addRoleDialog.title")}</DialogTitle>
          <DialogDescription>
            {t("pipeline.lifecycle.addRoleDialog.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-[16px]">
          <div>
            <label
              htmlFor="lifecycle-add-role-name"
              className="mb-[6px] block text-fine font-semibold text-ink-2"
            >
              {t("pipeline.lifecycle.role.nameLabel")}
            </label>
            <Input
              id="lifecycle-add-role-name"
              data-testid="lifecycle-add-role-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("pipeline.lifecycle.role.namePlaceholder")}
              autoFocus
            />
            {duplicate && (
              <p
                className="mt-[6px] text-small text-failure"
                data-testid="lifecycle-add-role-duplicate"
              >
                {t("pipeline.lifecycle.errors.duplicateRoleName", { role: trimmed })}
              </p>
            )}
          </div>

          <fieldset className="space-y-[6px]">
            <legend className="mb-[6px] text-fine font-semibold text-ink-2">
              {t("pipeline.lifecycle.template.label")}
            </legend>
            <div className="grid gap-[8px] sm:grid-cols-2">
              {LIFECYCLE_TEMPLATE_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTemplate(key)}
                  aria-pressed={template === key}
                  data-testid={`lifecycle-template-${key}`}
                  className={cn(
                    "min-h-[44px] rounded-[var(--radius-cap)] border px-[12px] py-[8px] text-left text-small transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    template === key
                      ? "border-control bg-surface-1 font-bold text-foreground ring-1 ring-control"
                      : "border-border text-ink-2 hover:border-control hover:bg-surface-1",
                  )}
                >
                  {t(`pipeline.lifecycle.template.${key}`)}
                </button>
              ))}
            </div>
          </fieldset>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            data-testid="lifecycle-add-role-submit"
            disabled={submitDisabled}
            onClick={() => {
              onSubmit(trimmed, template);
              onOpenChange(false);
            }}
          >
            {t("pipeline.lifecycle.addRoleDialog.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
