// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, type Location } from "react-router-dom";
import type { LampKind } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isApiError } from "@/lib/api-error";
import { formatDateTime, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAuthModes } from "@/features/auth/api/use-auth-modes";
import { Notice } from "@/features/auth/components/Notice";
import {
  StandaloneFact,
  StandaloneFacts,
  StandaloneHeading,
  StandaloneOutcome,
  StandalonePage,
} from "@/features/auth/components/StandalonePage";
import { useDocumentTitle } from "@/features/goto/use-document-title";
import {
  forgetReturnedFromSignIn,
  redirectToLogin,
  returnedFromSignInTo,
} from "@/features/auth/redirect-to-login";
import {
  useCompanionPairing,
  useDecidePairing,
  type PairingRequest,
} from "../api/use-companion-pairing";
import { normalizeUserCode } from "../user-code";
import {
  carryPairingCode,
  forgetCarriedPairingCode,
  readCarriedPairingCode,
} from "../pairing-code-carry";

type View =
  | "companionOff"
  | "enterCode"
  | "loading"
  | "signIn"
  | "invalid"
  | "rateLimited"
  | "unavailable"
  | "pending"
  | "approved"
  | "denied"
  | "expired";

const SESSION_ERROR_CODES = new Set([
  "authentication_required",
  "session_invalid",
  "session_user_not_found",
]);

function failureView(error: unknown): View {
  if (!isApiError(error)) return "unavailable";
  if (error.status === 401 || (error.status === 403 && SESSION_ERROR_CODES.has(error.errorCode ?? ""))) {
    return "signIn";
  }
  if (error.status === 404) return "invalid";
  if (error.status === 429) return "rateLimited";
  if (error.errorCode === "pairing_expired") return "expired";
  if (error.errorCode === "pairing_denied") return "denied";
  if (error.errorCode === "pairing_consumed" || error.errorCode === "pairing_approved") {
    return "approved";
  }
  return "unavailable";
}

function stateView(request: PairingRequest): View {
  switch (request.state) {
    case "pending":
      return "pending";
    case "approved":
    case "consumed":
      return "approved";
    case "denied":
      return "denied";
    case "expired":
      return "expired";
  }
}

// `#code=` (current links: a fragment never reaches a server) or the legacy
// `?code=`.
function codeFromLink(location: Location): string | null {
  return (
    new URLSearchParams(location.hash.replace(/^#/, "")).get("code") ??
    new URLSearchParams(location.search).get("code")
  );
}

type OutcomeKey = "companionOff" | "approved" | "denied" | "expired" | "invalid";

// Shape plus word: only an unrecognised code is a failure; the rest are quiet
// ends of the flow.
const OUTCOME_LAMP: Record<OutcomeKey, LampKind> = {
  approved: "done",
  denied: "idle",
  companionOff: "idle",
  expired: "idle",
  invalid: "failure",
};

// 44px touch targets on a phone, the comps' 40px from the small breakpoint up.
const ACTION_SIZE = "h-[44px] text-body sm:h-[40px]";

const FINISHED_VIEWS: ReadonlySet<View> = new Set([
  "companionOff",
  "approved",
  "denied",
  "expired",
  "invalid",
]);

export function CompanionPairPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  // A bare visit refills a carried code only when sign-in just returned here:
  // a later visit in the same tab starts clean.
  const [linkedCode] = useState(
    () =>
      codeFromLink(location) ??
      (returnedFromSignInTo(location.pathname) ? readCarriedPairingCode() : null) ??
      "",
  );
  const [userCode, setUserCode] = useState(() => normalizeUserCode(linkedCode));
  // Only a value that can be a code reaches the field: a link anyone can craft
  // must not put its own sentence on this page.
  const [typedCode, setTypedCode] = useState(userCode ?? "");
  const [typedMalformed, setTypedMalformed] = useState(false);

  // Read in render, which may run twice (StrictMode); forgotten once mounted.
  useEffect(() => forgetReturnedFromSignIn(), []);

  // The code leaves the address bar before anything else happens, so it is
  // not kept in history, bookmarks or a later sign-in return path.
  useEffect(() => {
    if (codeFromLink(location) === null) return;
    const search = new URLSearchParams(location.search);
    search.delete("code");
    const rest = search.toString();
    navigate({ pathname: location.pathname, search: rest ? `?${rest}` : "", hash: "" }, { replace: true });
  }, [location, navigate]);
  // Unreadable modes fall through to the lookup, which the server answers.
  const modes = useAuthModes();
  const companionOff = modes.data?.companion_enabled === false;
  const lookup = useCompanionPairing(modes.isPending || companionOff ? null : userCode);
  const approve = useDecidePairing(userCode ?? "", "approve");
  const deny = useDecidePairing(userCode ?? "", "deny");
  const decisionError = approve.error ?? deny.error;

  let view: View;
  if (companionOff) view = "companionOff";
  else if (userCode === null) view = typedMalformed ? "invalid" : "enterCode";
  else if (lookup.isPending) view = "loading";
  else if (lookup.isError) view = failureView(lookup.error);
  else if (decisionError && failureView(decisionError) !== "unavailable") view = failureView(decisionError);
  else view = stateView(lookup.data);

  const submitCode = (event: React.FormEvent) => {
    event.preventDefault();
    const code = normalizeUserCode(typedCode);
    setTypedMalformed(code === null);
    if (code === null) return;
    approve.reset();
    deny.reset();
    setTypedCode(code);
    setUserCode(code);
  };

  // Sign-in is a full-page round trip; the code waits in this tab, not in a URL.
  useEffect(() => {
    if (userCode === null) return;
    if (FINISHED_VIEWS.has(view)) forgetCarriedPairingCode();
    else carryPairingCode(userCode);
  }, [userCode, view]);

  const deciding = approve.isPending || deny.isPending;
  useDocumentTitle([t("companionPairing.title")]);
  const showsCodeForm =
    view !== "companionOff" && view !== "approved" && view !== "denied" && view !== "signIn";

  return (
    <StandalonePage>
      <StandaloneHeading title={t("companionPairing.title")} lead={t("companionPairing.subtitle")} />

      {showsCodeForm && (
        <form onSubmit={submitCode} noValidate className="mt-7">
          <label htmlFor="companion-pairing-code" className="mb-[6px] block text-small font-semibold">
            {t("companionPairing.codeLabel")}
          </label>
          <div className="flex gap-2">
            <Input
              id="companion-pairing-code"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="h-[44px] font-data text-lead tracking-[0.12em] sm:h-[40px] md:text-lead"
              value={typedCode}
              onChange={(event) => setTypedCode(event.target.value)}
            />
            <Button type="submit" variant="outline" className={cn("shrink-0", ACTION_SIZE)}>
              {t("companionPairing.continue")}
            </Button>
          </div>
        </form>
      )}

      {view === "loading" && (
        <p role="status" className="mt-6 text-body text-muted-foreground">
          {t("companionPairing.loading")}
        </p>
      )}

      {view === "pending" && lookup.data && (
        <section className="mt-8">
          <StandaloneFacts>
            <StandaloneFact term={t("companionPairing.device")} className="font-semibold">
              {lookup.data.name ?? t("companionPairing.unnamedDevice")}
            </StandaloneFact>
            <StandaloneFact term={t("companionPairing.platform")} className="font-data text-figure tracking-[-0.01em]">
              {`${lookup.data.platform}/${lookup.data.arch}`}
            </StandaloneFact>
            <StandaloneFact term={t("companionPairing.requested")}>
              {formatDateTime(lookup.data.requested_at)}
            </StandaloneFact>
            <StandaloneFact term={t("companionPairing.expires")}>
              {formatTime(lookup.data.expires_at)}
            </StandaloneFact>
          </StandaloneFacts>
          <Notice kind="waiting" className="mt-4 text-body font-medium">
            {t("companionPairing.warning")}
          </Notice>
          {decisionError && <Notice className="mt-4">{t("companionPairing.unavailable")}</Notice>}
          <div className="mt-6 flex gap-2">
            <Button className={cn("flex-1", ACTION_SIZE)} disabled={deciding} onClick={() => approve.mutate()}>
              {t("companionPairing.approve")}
            </Button>
            <Button
              className={cn("flex-1", ACTION_SIZE)}
              variant="outline"
              disabled={deciding}
              onClick={() => deny.mutate()}
            >
              {t("companionPairing.deny")}
            </Button>
          </div>
        </section>
      )}

      {view === "companionOff" && <Outcome outcome="companionOff" />}
      {view === "approved" && <Outcome outcome="approved" />}
      {view === "denied" && <Outcome outcome="denied" />}
      {view === "expired" && <Outcome outcome="expired" />}
      {view === "invalid" && <Outcome outcome="invalid" />}
      {view === "rateLimited" && <Notice className="mt-6">{t("companionPairing.rateLimited")}</Notice>}
      {view === "unavailable" && <Notice className="mt-6">{t("companionPairing.unavailable")}</Notice>}
      {view === "signIn" && (
        <div className="mt-7 space-y-4">
          <p className="text-body text-ink-2">{t("companionPairing.signInBody")}</p>
          <Button className={ACTION_SIZE} onClick={() => redirectToLogin()}>
            {t("companionPairing.signIn")}
          </Button>
        </div>
      )}
    </StandalonePage>
  );
}

function Outcome({ outcome }: { outcome: OutcomeKey }) {
  const { t } = useTranslation();
  return (
    <StandaloneOutcome
      lamp={OUTCOME_LAMP[outcome]}
      title={t(`companionPairing.outcome.${outcome}.title`)}
      body={t(`companionPairing.outcome.${outcome}.body`)}
    />
  );
}
