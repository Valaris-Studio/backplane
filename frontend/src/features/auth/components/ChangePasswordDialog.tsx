// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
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
import { isApiError } from "@/lib/api-error";
import { useCurrentUser } from "@/features/notifications/api/use-current-user";
import { useChangePassword } from "../api/use-account";
import { MIN_PASSWORD_LENGTH } from "../api/use-setup-status";
import { AuthField } from "./AuthField";
import { Notice } from "./Notice";

interface ChangePasswordFieldErrors {
  next?: string;
  confirm?: string;
}

interface ChangePasswordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Change-own-password form. Callers gate rendering/opening on
// `modes.password_enabled` — an OIDC/IAP session has no local credential.
export function ChangePasswordDialog({
  open,
  onOpenChange,
}: ChangePasswordDialogProps) {
  const { t } = useTranslation();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldErrors, setFieldErrors] = useState<ChangePasswordFieldErrors>({});
  const changePassword = useChangePassword();
  const { data: me } = useCurrentUser();
  // The endpoint's only 400 is current_password_incorrect (a lockout answers the same).
  const currentPasswordRejected =
    isApiError(changePassword.error) && changePassword.error.status === 400;

  const reset = () => {
    setCurrent("");
    setNext("");
    setConfirm("");
    setFieldErrors({});
    changePassword.reset();
  };

  const handleOpenChange = (value: boolean) => {
    onOpenChange(value);
    if (!value) reset();
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (next !== confirm) {
      setFieldErrors({ confirm: t("auth.passwordMismatch") });
      return;
    }
    if (next.length < MIN_PASSWORD_LENGTH) {
      setFieldErrors({ next: t("auth.passwordMinLength", { min: MIN_PASSWORD_LENGTH }) });
      return;
    }
    setFieldErrors({});
    changePassword.mutate(
      { current_password: current, new_password: next },
      { onSuccess: () => handleOpenChange(false) },
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <DialogHeader>
            <DialogTitle>{t("auth.changePassword")}</DialogTitle>
            <DialogDescription>
              {t("auth.changePasswordSubtitle")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-[18px]">
            {/* Hidden username lets password managers associate the
                new-password fields with the right account. */}
            <input
              type="text"
              name="username"
              autoComplete="username"
              value={me?.email ?? ""}
              readOnly
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
            />
            <AuthField
              id="current-password"
              label={t("auth.currentPassword")}
              error={currentPasswordRejected ? t("auth.currentPasswordIncorrect") : null}
              type="password"
              autoComplete="current-password"
              required
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
            />
            <AuthField
              id="new-password"
              label={t("auth.newPassword")}
              hint={t("auth.passwordMinLength", { min: MIN_PASSWORD_LENGTH })}
              error={fieldErrors.next}
              type="password"
              autoComplete="new-password"
              required
              value={next}
              onChange={(event) => setNext(event.target.value)}
            />
            <AuthField
              id="confirm-new-password"
              label={t("auth.confirmPassword")}
              error={fieldErrors.confirm}
              type="password"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />

            {changePassword.isError && !currentPasswordRejected && (
              <Notice>{t("auth.changePasswordFailed")}</Notice>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={changePassword.isPending}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
