// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import type { LampKind } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { isApiError } from "@/lib/api-error";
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
import { isDisplayableErrorCode } from "@/features/auth/displayable-error-code";
import { redirectToLogin } from "@/features/auth/redirect-to-login";
import { useDocumentTitle } from "@/features/goto/use-document-title";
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

// Shape plus word: only a refused or dead request is a failure; the rest are
// quiet ends of the flow.
const OUTCOME_LAMP: Record<OutcomeKey, LampKind> = {
  approved: "done",
  denied: "idle",
  remoteMcpOff: "idle",
  expired: "idle",
  refused: "failure",
  invalid: "failure",
};

// 44px touch targets on a phone, the comps' 40px from the small breakpoint up.
const ACTION_SIZE = "h-[44px] text-body sm:h-[40px]";
const SECTION_LEGEND =
  "w-full border-b border-border pb-2 font-display text-section font-semibold tracking-[-0.005em] text-foreground";
const MACHINE_VALUE = "font-data text-figure tracking-[-0.01em] text-muted-foreground";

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
  useDocumentTitle([t("mcpConnect.documentTitle")]);

  return (
    <StandalonePage width="review">
      <StandaloneHeading title={t("mcpConnect.title")} lead={t("mcpConnect.subtitle")} />

      {view === "loading" && (
        <p role="status" className="mt-7 text-body text-muted-foreground">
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
        <Outcome outcome={approved ? "approved" : "denied"} host={lookup.data.client.redirect_host} />
      )}
      {view === "remoteMcpOff" && <Outcome outcome="remoteMcpOff" />}
      {view === "refused" && (
        <Outcome outcome="refused">
          {isDisplayableErrorCode(refusalCode) && (
            <dl className="mt-3 flex flex-wrap items-baseline gap-x-2 text-small">
              <dt className="text-muted-foreground">{t("mcpConnect.errorCode")}</dt>
              <dd>
                <code className="font-data text-figure text-foreground">{refusalCode}</code>
              </dd>
            </dl>
          )}
        </Outcome>
      )}
      {view === "invalid" && <Outcome outcome="invalid" />}
      {view === "expired" && <Outcome outcome="expired" />}

      {(view === "loadFailed" || view === "rateLimited") && (
        <div className="mt-7 space-y-4">
          <Notice>{t(view === "rateLimited" ? "mcpConnect.rateLimited" : "mcpConnect.loadFailed")}</Notice>
          <Button
            variant="outline"
            className={ACTION_SIZE}
            disabled={lookup.isFetching}
            onClick={() => void lookup.refetch()}
          >
            {t("mcpConnect.tryAgain")}
          </Button>
        </div>
      )}

      {view === "signIn" && (
        <div className="mt-7 space-y-4">
          <p className="text-body text-ink-2">{t("mcpConnect.signInBody")}</p>
          <Button className={ACTION_SIZE} onClick={() => redirectToLogin()}>
            {t("mcpConnect.signIn")}
          </Button>
        </div>
      )}
    </StandalonePage>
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
    <form onSubmit={allow} noValidate className="mt-7">
      <StandaloneFacts>
        <StandaloneFact term={t("mcpConnect.agent")} className="font-semibold">
          {client.name ?? t("mcpConnect.unnamedAgent")}
        </StandaloneFact>
        <StandaloneFact term={t("mcpConnect.clientId")} className="font-data text-figure tracking-[-0.01em]">
          {client.client_id}
        </StandaloneFact>
        {website && (
          <StandaloneFact term={t("mcpConnect.website")}>
            <a
              href={website.href}
              target="_blank"
              rel="noopener noreferrer"
              className="wrap-anywhere underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 hover:decoration-current focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {website.host}
            </a>
          </StandaloneFact>
        )}
        <StandaloneFact term={t("mcpConnect.signedInAs")} className="font-medium">
          {account.email}
        </StandaloneFact>
      </StandaloneFacts>
      <div className="mt-4 space-y-2 text-body">
        <p className="text-muted-foreground">{t("mcpConnect.unverified")}</p>
        <p className="text-ink-2">{t("mcpConnect.returnsTo", { host: client.redirect_host })}</p>
        <Notice kind="waiting" className="pt-1 font-medium">
          {t("mcpConnect.warning")}
        </Notice>
      </div>

      {isAccountChangedError(decisionError) && (
        <Notice kind="waiting" role="alert" className="mt-5">
          {t("mcpConnect.accountChanged", { email: account.email })}
        </Notice>
      )}

      <fieldset className="mt-8 min-w-0">
        <legend className={SECTION_LEGEND}>{t("mcpConnect.workspaces")}</legend>
        {workspaces.length === 0 ? (
          <p className="mt-3 text-body text-ink-2">{t("mcpConnect.noWorkspaces")}</p>
        ) : (
          <>
            <p className="mt-3 text-small text-ink-2">{t("mcpConnect.chooseWorkspaces")}</p>
            <WorkspaceAccessPicker
              className="mt-3"
              workspaces={workspaces}
              value={selection}
              onChange={changeSelection}
              disabled={busy}
            />
          </>
        )}
      </fieldset>

      <fieldset className="mt-8 min-w-0">
        <legend className={SECTION_LEGEND}>{t("mcpConnect.permissions")}</legend>
        <ul className="text-body">
          <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-border py-2.5">
            <span>{t("mcpConnect.readBoards")}</span>
            <code className={MACHINE_VALUE}>{BOARDS_READ}</code>
          </li>
          {offlineRequested && (
            <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-border py-2.5">
              <span>{t("mcpConnect.staysConnected")}</span>
              <code className={MACHINE_VALUE}>{OFFLINE_ACCESS}</code>
            </li>
          )}
        </ul>
        <div className="mt-3.5 space-y-3.5 [&_label]:text-body">
          {/* A read, so no workspace role ever disables it. */}
          {resolutionRequested && (
            <Checkbox
              checked={readsResolution}
              onCheckedChange={setReadsResolution}
              disabled={busy}
              label={t("mcpConnect.readResolution")}
              description={<code className={MACHINE_VALUE}>{RESOLUTION_READ}</code>}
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
                  <span className="block text-small">{t("mcpConnect.requestDecisionsDetail")}</span>{" "}
                  {readOnlyNames.length > 0 && (
                    <>
                      <span className="block text-small">
                        {t("mcpConnect.decisionsOnlyReadIn", {
                          workspaces: joinNames(readOnlyNames, i18n.resolvedLanguage),
                        })}
                      </span>{" "}
                    </>
                  )}
                  <code className={MACHINE_VALUE}>{DECISIONS_REQUEST}</code>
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
                writeHint("mcpConnect.notesNotAllowed") ?? <code className={MACHINE_VALUE}>{NOTES_WRITE}</code>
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
                writeHint("mcpConnect.cardsNotAllowed") ?? <code className={MACHINE_VALUE}>{CARDS_WRITE}</code>
              }
            />
          )}
        </div>
      </fieldset>

      {decisionError != null && !isAccountChangedError(decisionError) && (
        <Notice className="mt-6">{t(decisionErrorMessageKey(decisionError, grantedScopes))}</Notice>
      )}

      {allowHint !== null && (
        <p id={allowHintId} className="mt-6 text-small text-muted-foreground wrap-anywhere">
          {allowHint}
        </p>
      )}

      <div className="mt-6 flex gap-2">
        <Button
          type="submit"
          className={cn("flex-1", ACTION_SIZE)}
          disabled={busy || gap !== null}
          aria-describedby={allowHint !== null ? allowHintId : undefined}
        >
          {t("mcpConnect.allow")}
        </Button>
        <Button
          type="button"
          variant="outline"
          className={cn("flex-1", ACTION_SIZE)}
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
  outcome,
  host,
  children,
}: {
  outcome: OutcomeKey;
  host?: string;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <StandaloneOutcome
      lamp={OUTCOME_LAMP[outcome]}
      title={t(`mcpConnect.outcome.${outcome}.title`)}
      body={t(`mcpConnect.outcome.${outcome}.body`, { host })}
    >
      {children}
    </StandaloneOutcome>
  );
}
