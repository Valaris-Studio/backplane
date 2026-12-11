// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Clock, ShieldAlert, XCircle } from "lucide-react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { isApiError } from "@/lib/api-error";
import { useAuthModes } from "@/features/auth/api/use-auth-modes";
import { redirectToLogin } from "@/features/auth/redirect-to-login";
import {
  isAccountChangedError,
  useDecideMcpConsent,
  useMcpConsent,
  type McpConsentDecision,
  type McpConsentRequest,
} from "../api/use-mcp-consent";
import {
  BOARDS_READ,
  CARDS_WRITE,
  DECISIONS_REQUEST,
  NOTES_WRITE,
  OFFLINE_ACCESS,
  RESOLUTION_READ,
} from "../scopes";
import {
  accessibleWorkspace,
  chosenWorkspaces,
  joinNames,
  refusedWriteScope,
  selectionGap,
  workspaceChoices,
  type WorkspaceAccessSelection,
} from "../workspace-access";
import { WorkspaceAccessPicker } from "./WorkspaceAccessPicker";

type View =
  | "remoteMcpOff"
  | "refused"
  | "invalid"
  | "expired"
  | "loading"
  | "signIn"
  | "rateLimited"
  | "loadFailed"
  | "review"
  | "returning";

type OutcomeKey = "remoteMcpOff" | "refused" | "invalid" | "expired" | "approved" | "denied";

const SESSION_ERROR_CODES = new Set([
  "authentication_required",
  "session_invalid",
  "session_user_not_found",
]);

const REQUEST_GONE_CODES = new Set(["mcp_consent_request_invalid", "mcp_authorization_refused"]);

// A decision that ends in one of these cannot be retried from this screen.
const DECISION_END_VIEWS: ReadonlySet<View> = new Set(["signIn", "remoteMcpOff", "expired", "invalid"]);

const ADJUSTABLE_DECISION_ERRORS: Record<string, string> = {
  mcp_selection_not_allowed: "mcpConnect.decisionErrors.selectionNotAllowed",
  mcp_selection_required: "mcpConnect.decisionErrors.selectionRequired",
  mcp_selection_ambiguous: "mcpConnect.decisionErrors.selectionAmbiguous",
  mcp_scope_not_requested: "mcpConnect.decisionErrors.scopesNotAccepted",
  mcp_scope_baseline_required: "mcpConnect.decisionErrors.scopesNotAccepted",
};

const ROLE_REFUSALS = {
  [NOTES_WRITE]: "mcpConnect.decisionErrors.notesNotAllowed",
  [CARDS_WRITE]: "mcpConnect.decisionErrors.cardsNotAllowed",
} as const;

// The code arrives in a link anyone can craft: it is shown only when it looks
// like an OAuth error code, so the page cannot be made to display any text.
const OAUTH_ERROR_CODE = /^[a-z][a-z0-9_]{0,63}$/;

function failureView(error: unknown): View {
  if (!isApiError(error)) return "loadFailed";
  if (error.status === 401 || (error.status === 403 && SESSION_ERROR_CODES.has(error.errorCode ?? ""))) {
    return "signIn";
  }
  if (error.status === 404) return "remoteMcpOff";
  if (error.status === 429) return "rateLimited";
  if (error.errorCode === "mcp_consent_request_expired") return "expired";
  if (REQUEST_GONE_CODES.has(error.errorCode ?? "")) return "invalid";
  return "loadFailed";
}

function decisionErrorMessageKey(error: unknown, sentScopes: readonly string[]): string {
  if (!isApiError(error)) return "mcpConnect.decisionErrors.failed";
  if (error.status === 429) return "mcpConnect.rateLimited";
  if (error.errorCode === "mcp_scope_not_allowed_for_role") {
    return ROLE_REFUSALS[refusedWriteScope(error, sentScopes)];
  }
  return ADJUSTABLE_DECISION_ERRORS[error.errorCode ?? ""] ?? "mcpConnect.decisionErrors.failed";
}

// The website is the agent's own claim: linked only over https, never as
// javascript:, data: or plain http.
function httpsWebsite(uri: string | null): URL | null {
  if (!uri) return null;
  try {
    const url = new URL(uri);
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

export function McpConnectPage() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const refusalCode = searchParams.get("error");
  const request = searchParams.get("request") || null;

  // Unreadable modes fall through to the lookup, which the server answers.
  const modes = useAuthModes();
  const remoteMcpOff = modes.data?.remote_mcp_enabled === false;
  const lookup = useMcpConsent(
    modes.isPending || remoteMcpOff || refusalCode !== null ? null : request,
  );
  const decide = useDecideMcpConsent(request ?? "");
  const decisionView = decide.error ? failureView(decide.error) : null;

  let view: View;
  if (remoteMcpOff) view = "remoteMcpOff";
  else if (refusalCode !== null) view = "refused";
  else if (request === null) view = "invalid";
  else if (decide.isSuccess) view = "returning";
  else if (lookup.isPending) view = "loading";
  else if (lookup.isError) view = failureView(lookup.error);
  else if (decisionView && DECISION_END_VIEWS.has(decisionView)) view = decisionView;
  else view = "review";
  const approved = decide.variables?.decision === "approve";

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <BrandLogo className="mx-auto h-8 w-auto" />
        <div className="space-y-1.5 text-center">
          <h1 className="text-xl font-bold tracking-tight">{t("mcpConnect.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("mcpConnect.subtitle")}</p>
        </div>

        {view === "loading" && (
          <p role="status" className="text-center text-sm text-muted-foreground">
            {t("mcpConnect.loading")}
          </p>
        )}

        {view === "review" && lookup.data && (
          <ConsentReview
            // A refetched request (after the account changed) is reviewed from scratch.
            key={lookup.dataUpdatedAt}
            consent={lookup.data}
            busy={decide.isPending || lookup.isFetching}
            decisionError={decide.error}
            onDecide={(decision) => decide.mutate(decision)}
          />
        )}

        {view === "returning" && lookup.data && (
          <Outcome
            icon={
              approved ? (
                <CheckCircle2 className="h-6 w-6 text-emerald-600" />
              ) : (
                <XCircle className="h-6 w-6 text-muted-foreground" />
              )
            }
            outcome={approved ? "approved" : "denied"}
            host={lookup.data.client.redirect_host}
          />
        )}
        {view === "remoteMcpOff" && (
          <Outcome icon={<XCircle className="h-6 w-6 text-muted-foreground" />} outcome="remoteMcpOff" />
        )}
        {view === "refused" && (
          <Outcome icon={<XCircle className="h-6 w-6 text-destructive" />} outcome="refused">
            {refusalCode !== null && OAUTH_ERROR_CODE.test(refusalCode) && (
              <dl className="flex flex-wrap justify-center gap-x-2 text-sm">
                <dt className="text-muted-foreground">{t("mcpConnect.errorCode")}</dt>
                <dd>
                  <code className="font-mono">{refusalCode}</code>
                </dd>
              </dl>
            )}
          </Outcome>
        )}
        {view === "invalid" && (
          <Outcome icon={<XCircle className="h-6 w-6 text-destructive" />} outcome="invalid" />
        )}
        {view === "expired" && (
          <Outcome icon={<Clock className="h-6 w-6 text-muted-foreground" />} outcome="expired" />
        )}

        {(view === "loadFailed" || view === "rateLimited") && (
          <div className="space-y-3 text-center">
            <p role="alert" className="text-sm text-destructive">
              {t(view === "rateLimited" ? "mcpConnect.rateLimited" : "mcpConnect.loadFailed")}
            </p>
            <Button variant="outline" disabled={lookup.isFetching} onClick={() => void lookup.refetch()}>
              {t("mcpConnect.tryAgain")}
            </Button>
          </div>
        )}

        {view === "signIn" && (
          <div className="space-y-3 text-center">
            <p className="text-sm text-muted-foreground">{t("mcpConnect.signInBody")}</p>
            <Button onClick={() => redirectToLogin()}>{t("mcpConnect.signIn")}</Button>
          </div>
        )}
      </div>
    </div>
  );
}

function ConsentReview({
  consent,
  busy,
  decisionError,
  onDecide,
}: {
  consent: McpConsentRequest;
  busy: boolean;
  decisionError: unknown;
  onDecide: (decision: McpConsentDecision) => void;
}) {
  const { t, i18n } = useTranslation();
  const allowHintId = useId();
  const { client, account } = consent;
  const workspaces = useMemo(() => consent.workspaces.map(accessibleWorkspace), [consent.workspaces]);
  const [selection, setSelection] = useState<WorkspaceAccessSelection>(() =>
    workspaces.length === 1
      ? new Map([[workspaces[0]!.id, { allBoards: false, boardIds: new Set<string>() }]])
      : new Map(),
  );
  const [leavesNotes, setLeavesNotes] = useState(false);
  const [changesCards, setChangesCards] = useState(false);
  const [readsResolution, setReadsResolution] = useState(false);
  const [requestsDecisions, setRequestsDecisions] = useState(false);

  const chosen = chosenWorkspaces(workspaces, selection);
  const writableSomewhere = chosen.some(({ canWrite }) => canWrite);
  const readOnlyNames = chosen.filter(({ canWrite }) => !canWrite).map(({ name }) => name);
  const gap = selectionGap(workspaces, selection);
  const notesRequested = consent.requested_scopes.includes(NOTES_WRITE);
  const cardsRequested = consent.requested_scopes.includes(CARDS_WRITE);
  const resolutionRequested = consent.requested_scopes.includes(RESOLUTION_READ);
  const decisionsRequested = consent.requested_scopes.includes(DECISIONS_REQUEST);
  const offlineRequested = consent.requested_scopes.includes(OFFLINE_ACCESS);
  const website = httpsWebsite(client.uri);
  const grantedScopes = [
    BOARDS_READ,
    ...(leavesNotes ? [NOTES_WRITE] : []),
    ...(changesCards ? [CARDS_WRITE] : []),
    ...(readsResolution ? [RESOLUTION_READ] : []),
    ...(requestsDecisions ? [DECISIONS_REQUEST] : []),
    ...(offlineRequested ? [OFFLINE_ACCESS] : []),
  ];

  // A write nobody could use in the chosen workspaces is not kept ticked.
  const changeSelection = (next: WorkspaceAccessSelection) => {
    setSelection(next);
    if (!chosenWorkspaces(workspaces, next).some(({ canWrite }) => canWrite)) {
      setLeavesNotes(false);
      setChangesCards(false);
    }
  };

  const allow = (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || gap !== null) return;
    onDecide({
      decision: "approve",
      account_id: account.id,
      workspaces: workspaceChoices(workspaces, selection),
      scopes: grantedScopes,
    });
  };

  const writeHint = (notAllowedKey: string): string | undefined => {
    if (chosen.length === 0) return t("mcpConnect.notesNeedWorkspace");
    if (!writableSomewhere) return t(notAllowedKey);
    if (readOnlyNames.length > 0) {
      return t("mcpConnect.writesOnlyWhereAllowed", {
        workspaces: joinNames(readOnlyNames, i18n.resolvedLanguage),
      });
    }
    return undefined;
  };

  let allowHint: string | null = null;
  if (workspaces.length > 0 && gap?.kind === "noWorkspace") allowHint = t("mcpConnect.chooseAWorkspace");
  else if (gap?.kind === "noBoards") allowHint = t("mcpConnect.chooseBoardsIn", { workspace: gap.workspace.name });

  return (
    <form onSubmit={allow} noValidate className="space-y-5 rounded-lg border bg-card p-4">
      <dl className="space-y-3 text-sm">
        <div>
          <dt className="text-muted-foreground">{t("mcpConnect.agent")}</dt>
          <dd className="font-medium wrap-anywhere">{client.name ?? t("mcpConnect.unnamedAgent")}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("mcpConnect.clientId")}</dt>
          <dd className="font-mono text-xs wrap-anywhere">{client.client_id}</dd>
        </div>
        {website && (
          <div>
            <dt className="text-muted-foreground">{t("mcpConnect.website")}</dt>
            <dd className="wrap-anywhere">
              <a
                href={website.href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {website.host}
              </a>
            </dd>
          </div>
        )}
        <div>
          <dt className="text-muted-foreground">{t("mcpConnect.signedInAs")}</dt>
          <dd className="font-medium wrap-anywhere">{account.email}</dd>
        </div>
      </dl>
      <div className="space-y-2 text-sm">
        <p className="text-muted-foreground">{t("mcpConnect.unverified")}</p>
        <p>{t("mcpConnect.returnsTo", { host: client.redirect_host })}</p>
        <p className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2">
          <ShieldAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>{t("mcpConnect.warning")}</span>
        </p>
      </div>

      {isAccountChangedError(decisionError) && (
        <p role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          {t("mcpConnect.accountChanged", { email: account.email })}
        </p>
      )}

      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-semibold">{t("mcpConnect.workspaces")}</legend>
        {workspaces.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("mcpConnect.noWorkspaces")}</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{t("mcpConnect.chooseWorkspaces")}</p>
            <WorkspaceAccessPicker
              workspaces={workspaces}
              value={selection}
              onChange={changeSelection}
              disabled={busy}
            />
          </>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-semibold">{t("mcpConnect.permissions")}</legend>
        <ul className="space-y-2 text-sm">
          <li className="flex flex-wrap items-baseline justify-between gap-x-2">
            <span>{t("mcpConnect.readBoards")}</span>
            <code className="font-mono text-xs text-muted-foreground">{BOARDS_READ}</code>
          </li>
          {offlineRequested && (
            <li className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span>{t("mcpConnect.staysConnected")}</span>
              <code className="font-mono text-xs text-muted-foreground">{OFFLINE_ACCESS}</code>
            </li>
          )}
        </ul>
        {/* A read, so no workspace role ever disables it. */}
        {resolutionRequested && (
          <Checkbox
            checked={readsResolution}
            onCheckedChange={setReadsResolution}
            disabled={busy}
            label={t("mcpConnect.readResolution")}
            description={<code className="font-mono">{RESOLUTION_READ}</code>}
          />
        )}
        {/* Any role may grant it: where the role cannot change anything, it only reads. */}
        {decisionsRequested && (
          <Checkbox
            checked={requestsDecisions}
            onCheckedChange={setRequestsDecisions}
            disabled={busy}
            label={t("mcpConnect.requestDecisions")}
            description={
              <>
                <span className="block">{t("mcpConnect.requestDecisionsDetail")}</span>{" "}
                {readOnlyNames.length > 0 && (
                  <>
                    <span className="block">
                      {t("mcpConnect.decisionsOnlyReadIn", {
                        workspaces: joinNames(readOnlyNames, i18n.resolvedLanguage),
                      })}
                    </span>{" "}
                  </>
                )}
                <code className="font-mono">{DECISIONS_REQUEST}</code>
              </>
            }
          />
        )}
        {notesRequested && (
          <Checkbox
            checked={leavesNotes}
            onCheckedChange={setLeavesNotes}
            disabled={busy || !writableSomewhere}
            label={t("mcpConnect.leaveNotes")}
            description={
              writeHint("mcpConnect.notesNotAllowed") ?? <code className="font-mono">{NOTES_WRITE}</code>
            }
          />
        )}
        {cardsRequested && (
          <Checkbox
            checked={changesCards}
            onCheckedChange={setChangesCards}
            disabled={busy || !writableSomewhere}
            label={t("mcpConnect.changeCards")}
            description={
              writeHint("mcpConnect.cardsNotAllowed") ?? <code className="font-mono">{CARDS_WRITE}</code>
            }
          />
        )}
      </fieldset>

      {decisionError != null && !isAccountChangedError(decisionError) && (
        <p role="alert" className="text-sm text-destructive">
          {t(decisionErrorMessageKey(decisionError, grantedScopes))}
        </p>
      )}

      {allowHint !== null && (
        <p id={allowHintId} className="text-sm text-muted-foreground wrap-anywhere">
          {allowHint}
        </p>
      )}

      <div className="flex gap-2">
        <Button
          type="submit"
          className="flex-1"
          disabled={busy || gap !== null}
          aria-describedby={allowHint !== null ? allowHintId : undefined}
        >
          {t("mcpConnect.allow")}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="flex-1"
          disabled={busy}
          onClick={() => onDecide({ decision: "deny", account_id: account.id })}
        >
          {t("mcpConnect.cancel")}
        </Button>
      </div>
    </form>
  );
}

function Outcome({
  icon,
  outcome,
  host,
  children,
}: {
  icon: React.ReactNode;
  outcome: OutcomeKey;
  host?: string;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <section
      role="status"
      className="flex flex-col items-center gap-2 rounded-lg border bg-card p-6 text-center"
    >
      {icon}
      <h2 className="text-base font-semibold">{t(`mcpConnect.outcome.${outcome}.title`)}</h2>
      <p className="text-sm text-muted-foreground">{t(`mcpConnect.outcome.${outcome}.body`, { host })}</p>
      {children}
    </section>
  );
}
