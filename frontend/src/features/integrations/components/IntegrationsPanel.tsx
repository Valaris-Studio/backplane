// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { EmptyState } from "@/components/layout/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { Lamp } from "@/components/signal";
import { SettingsSection } from "@/features/settings/components/SettingsSection";
import { useGitConnections } from "../api/use-git-connections";
import { useIntegrationsConfigStatus } from "../api/use-integrations-config-status";
import { useWorkspaceAdmin } from "@/hooks/useWorkspaceAdmin";
import { ConnectionList } from "./ConnectionList";
import { ConnectGitHubButton } from "./ConnectGitHubButton";
import { AddTokenButton } from "./AddTokenButton";
import { AddTokenConnectionDialog } from "./AddTokenConnectionDialog";

interface IntegrationsPanelProps {
  slug: string;
}

// Whitelist of OAuth-failure reasons we know how to phrase. Anything outside
// the list falls back to the generic message so we never echo unexpected
// query-string content into the UI.
const KNOWN_OAUTH_ERRORS = new Set([
  "state_invalid",
  "state_expired",
  "github_denied",
]);

function resolveOAuthErrorKey(raw: string | null): string {
  if (!raw) return "integrations.oauthError.default";
  return KNOWN_OAUTH_ERRORS.has(raw)
    ? `integrations.oauthError.${raw}`
    : "integrations.oauthError.default";
}

// The backend sends the OAuth round trip back to `/{slug}/settings#integrations`;
// the settings page brings that anchor into view.
export function IntegrationsPanel({ slug }: IntegrationsPanelProps) {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();

  const connectionsQuery = useGitConnections(slug);
  const configStatus = useIntegrationsConfigStatus();
  const { isAdmin, isLoading: roleLoading, isError: roleCheckFailed } = useWorkspaceAdmin(slug);

  // Capture the OAuth error reason on first render then immediately strip the
  // param. Using state (not the live searchParams) so the dismiss button can
  // hide the alert without re-reading the URL.
  const [oauthError, setOauthError] = useState<string | null>(() =>
    searchParams.get("oauth_error"),
  );
  const [tokenDialogOpen, setTokenDialogOpen] = useState(false);

  useEffect(() => {
    if (!searchParams.get("oauth_error")) return;
    const next = new URLSearchParams(searchParams);
    next.delete("oauth_error");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const connections = connectionsQuery.data ?? [];
  // The empty state owns the CTAs when there is nothing to list, so the header
  // pair would only duplicate them.
  const showHeaderCta = connections.length > 0;

  return (
    <SettingsSection
      id="integrations"
      title={t("integrations.title")}
      description={
        <>
          <p>{t("integrations.subtitle")}</p>
          {/* A failed role read must not tell an admin they lack the role. */}
          {!roleLoading && !isAdmin ? (
            <p className="mt-1">
              {t(roleCheckFailed ? "integrations.roleCheckFailed" : "integrations.adminOnly")}
            </p>
          ) : null}
          {/* An unavailable control is explained in words, not only on hover. */}
          {configStatus.data?.github_oauth_configured === false ? (
            <p className="mt-1">{t("integrations.notConfiguredTooltip")}</p>
          ) : null}
          {configStatus.data?.token_storage_configured === false ? (
            <p className="mt-1">{t("integrations.tokenStorageNotConfiguredTooltip")}</p>
          ) : null}
        </>
      }
      actions={
        showHeaderCta ? (
          <>
            <AddTokenButton onClick={() => setTokenDialogOpen(true)} disabled={!isAdmin} />
            <ConnectGitHubButton slug={slug} disabled={!isAdmin} />
          </>
        ) : null
      }
    >
      {oauthError ? (
        <div
          role="alert"
          className="flex flex-wrap items-start gap-x-3 gap-y-2 rounded-sm bg-surface-1 px-3.5 py-3 text-body shadow-[inset_0_0_0_1px_var(--color-control)]"
        >
          <Lamp kind="failure" className="mt-1" />
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="font-semibold text-failure">{t("integrations.oauthError.title")}</p>
            <p className="text-ink-2">{t(resolveOAuthErrorKey(oauthError))}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setOauthError(null)}>
            {t("common.close")}
          </Button>
        </div>
      ) : null}

      {connectionsQuery.isLoading ? (
        <SkeletonRegion label={t("integrations.loading")} className="border-t border-border">
          {[0, 1].map((row) => (
            <div key={row} className="flex items-center gap-3 border-b border-border py-3.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </SkeletonRegion>
      ) : connectionsQuery.isError ? (
        <EmptyState
          variant="error"
          headingLevel={3}
          title={t("integrations.loadErrorTitle")}
          description={t("integrations.loadError")}
          onRetry={() => void connectionsQuery.refetch()}
          retrying={connectionsQuery.isFetching}
          className="py-4"
        />
      ) : (
        <ConnectionList
          slug={slug}
          connections={connections}
          isAdmin={isAdmin}
          onAddToken={() => setTokenDialogOpen(true)}
        />
      )}

      <AddTokenConnectionDialog
        slug={slug}
        open={tokenDialogOpen}
        onOpenChange={setTokenDialogOpen}
      />
    </SettingsSection>
  );
}
