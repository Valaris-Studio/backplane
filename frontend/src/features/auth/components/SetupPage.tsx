// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate } from "react-router-dom";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useDocumentTitle } from "@/features/goto/use-document-title";
import {
  MIN_PASSWORD_LENGTH,
  useFirstRunSetup,
  useSetupStatus,
} from "../api/use-setup-status";
import { AuthField } from "./AuthField";
import { Notice } from "./Notice";
import { StandaloneHeading, StandalonePage } from "./StandalonePage";

interface SetupFieldErrors {
  password?: string;
  confirm?: string;
}

// The first screen a self-hoster ever sees: a fresh instance offers to create
// its admin account (L2). Renders only while the backend reports needs_setup:
// a stale cached `true` must not strand a configured instance here.
export function SetupPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: status, isError: statusUnknown } = useSetupStatus();
  const setup = useFirstRunSetup();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldErrors, setFieldErrors] = useState<SetupFieldErrors>({});
  useDocumentTitle([t("auth.setupTitle")]);

  if (statusUnknown || (status && !status.needs_setup)) {
    return <Navigate to="/" replace />;
  }
  if (!status) return null;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (password !== confirm) {
      setFieldErrors({ confirm: t("auth.passwordMismatch") });
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setFieldErrors({ password: t("auth.passwordMinLength", { min: MIN_PASSWORD_LENGTH }) });
      return;
    }
    setFieldErrors({});
    setup.mutate(
      { email: email.trim(), password },
      { onSuccess: () => navigate("/", { replace: true }) },
    );
  };

  return (
    <StandalonePage>
      <StandaloneHeading title={t("auth.setupTitle")} lead={t("auth.setupSubtitle")} />

      {/* noValidate: validation is handled above so messages are ours
          (translated, specific) rather than the browser's. */}
      <form onSubmit={handleSubmit} noValidate className="mt-7 space-y-[18px]">
        <AuthField
          id="setup-email"
          label={t("auth.email")}
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <AuthField
          id="setup-password"
          label={t("auth.password")}
          hint={t("auth.passwordMinLength", { min: MIN_PASSWORD_LENGTH })}
          error={fieldErrors.password}
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <AuthField
          id="setup-confirm"
          label={t("auth.confirmPassword")}
          error={fieldErrors.confirm}
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
        />

        {setup.isError && <Notice>{t("auth.setupFailed")}</Notice>}

        <button
          type="submit"
          disabled={setup.isPending}
          className={cn(buttonVariants(), "mt-[26px] h-[44px] w-full text-body sm:h-[40px]")}
        >
          {t("auth.createAccount")}
        </button>
      </form>
    </StandalonePage>
  );
}
