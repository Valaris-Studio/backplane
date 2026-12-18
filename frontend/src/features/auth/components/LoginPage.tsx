// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";
import { LogIn } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isApiError } from "@/lib/api-error";
import { useDocumentTitle } from "@/features/goto/use-document-title";
import { useAuthModes } from "../api/use-auth-modes";
import { useLogin } from "../api/use-login";
import { isDisplayableErrorCode } from "../displayable-error-code";
import { markReturnedFromSignIn, takeReturnPath } from "../redirect-to-login";
import { AuthField } from "./AuthField";
import { Notice } from "./Notice";
import { StandaloneHeading, StandalonePage } from "./StandalonePage";

const FULL_WIDTH_ACTION = "h-[44px] w-full text-body sm:h-[40px]";

// The OIDC callback redirects here with `?code=` on every failure. Codes are
// opaque by design (the backend never echoes tokens or upstream bodies), so a
// code Backplane could have sent is shown as is for a support conversation;
// any other value in the link is left out of the message. The password form's
// fetch errors are a separate channel below.
export function LoginPage() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { data: modes } = useAuthModes();
  const login = useLogin();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const signInFailed = searchParams.has("code");
  const linkCode = searchParams.get("code");
  const shownCode = isDisplayableErrorCode(linkCode) ? linkCode : null;
  useDocumentTitle([t("auth.signIn")]);

  const passwordEnabled = Boolean(modes?.password_enabled);
  const oidcEnabled = Boolean(modes?.oidc_enabled);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    // No client-side length rule: existing accounts may predate the setup
    // screen's minimum, and the server answers uniformly anyway.
    login.mutate(
      { email: email.trim(), password },
      {
        onSuccess: () => {
          const returnPath = takeReturnPath();
          if (returnPath) markReturnedFromSignIn(returnPath);
          navigate(returnPath ?? "/", { replace: true });
        },
      },
    );
  };

  return (
    <StandalonePage>
      <StandaloneHeading title={t("auth.signInTitle")} lead={t("auth.signInSubtitle")} />

      {signInFailed && (
        <Notice className="mt-6">
          {shownCode ? (
            <>
              {t("auth.signInFailed")}{" "}
              <code className="font-data text-figure text-foreground">{shownCode}</code>
            </>
          ) : (
            t("auth.signInFailedNoCode")
          )}
        </Notice>
      )}

      {passwordEnabled && (
        /* noValidate: validation is handled in-app so messages are ours
           (translated) rather than the browser's. */
        <form onSubmit={handleSubmit} noValidate className="mt-7 space-y-[18px]">
          <AuthField
            id="login-email"
            label={t("auth.email")}
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <AuthField
            id="login-password"
            label={t("auth.password")}
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />

          {login.isError && (
            <Notice>
              {/* The server's 401 is deliberately uniform (unknown email and
                  wrong password are indistinguishable): mirror it as-is. */}
              {isApiError(login.error) && login.error.status === 401
                ? t("auth.invalidCredentials")
                : t("auth.loginFailed")}
            </Notice>
          )}

          <button
            type="submit"
            disabled={login.isPending}
            className={cn(buttonVariants(), FULL_WIDTH_ACTION, "mt-[26px]")}
          >
            {t("auth.signIn")}
          </button>
        </form>
      )}

      {passwordEnabled && oidcEnabled && (
        <div className="my-[22px] flex items-center gap-3 text-small text-muted-foreground">
          <span aria-hidden className="h-px flex-1 bg-border" />
          {t("auth.or")}
          <span aria-hidden className="h-px flex-1 bg-border" />
        </div>
      )}

      {oidcEnabled && (
        <a
          href={modes?.login_path}
          className={cn(
            buttonVariants(passwordEnabled ? { variant: "outline" } : {}),
            FULL_WIDTH_ACTION,
            !passwordEnabled && "mt-7",
          )}
        >
          <LogIn aria-hidden />
          {passwordEnabled ? t("auth.continueWithSso") : t("auth.signIn")}
        </a>
      )}

      {!passwordEnabled && !oidcEnabled && (
        <p role="status" className="mt-7 text-body text-pretty text-ink-2">
          {t("auth.signInUpstream")}
        </p>
      )}
    </StandalonePage>
  );
}
