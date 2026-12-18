// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Github, GitBranch } from "lucide-react";
import { Lamp, Row, StatusLabel } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { formatExactDateTime, formatShortDate } from "@/lib/format";
import {
  useDeleteGitConnection,
  useVerifyGitConnection,
} from "../api/use-git-connections";
import { formatScopeList } from "../utils/format-scope";
import { CONNECTION_HEALTH_LAMP, resolveConnectionHealth } from "../utils/connection-health";
import { GitHubTokenGuidance } from "./GitHubTokenGuidance";
import type {
  GitConnection,
  GitConnectionCheck,
  GitProvider,
} from "@/types/git";

interface ConnectionRowProps {
  slug: string;
  connection: GitConnection;
  // Resolve the connecting user's display name. Returns null when membership
  // hasn't loaded yet — caller decides whether to show fallback (uuid suffix).
  resolveUserName?: (userId: string) => string | null;
  isAdmin: boolean;
}

const PROVIDER_ICONS: Record<GitProvider, typeof Github> = {
  github: Github,
  // Lucide doesn't ship gitlab/gitea/bitbucket marks; fall back to a neutral mark.
  gitlab: GitBranch,
  gitea: GitBranch,
  bitbucket: GitBranch,
  other: GitBranch,
};

function shortenUuid(uuid: string): string {
  return uuid.slice(0, 8);
}

export function ConnectionRow({
  slug,
  connection,
  resolveUserName,
  isAdmin,
}: ConnectionRowProps) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const [checks, setChecks] = useState<GitConnectionCheck[] | null>(null);
  const deleteConnection = useDeleteGitConnection(slug);
  const verifyConnection = useVerifyGitConnection(slug);

  const ProviderIcon = PROVIDER_ICONS[connection.provider] ?? GitBranch;
  const name = connection.account_login;
  const connectedByName =
    resolveUserName?.(connection.connected_by) ??
    shortenUuid(connection.connected_by);
  const scopesLabel = formatScopeList(connection.scopes);
  const health = resolveConnectionHealth(connection);
  const facts = [
    t(`gitRepos.providers.${connection.provider}`),
    t(`integrations.accountType.${connection.account_type}`),
    t(`integrations.authKind.${connection.auth_kind}`),
    scopesLabel,
  ].filter(Boolean);

  async function handleConfirmDelete() {
    await deleteConnection.mutateAsync(connection.id);
    setConfirming(false);
  }

  async function handleVerify() {
    // An unhealthy verdict arrives as a 200 with failing checks; only a
    // transport failure rejects, and the refreshed row's last_error covers it.
    const result = await verifyConnection.mutateAsync(connection.id);
    setChecks(result.checks);
  }

  return (
    <Row data-testid="integration-connection-row" className="py-3.5">
      <div className="min-w-0 space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h3 className="flex min-w-0 items-center gap-2 text-row font-semibold text-foreground">
                <ProviderIcon aria-hidden className="size-4 shrink-0 text-ink-2" />
                <span className="truncate">{name}</span>
              </h3>
              <span data-testid="connection-health-chip" className="text-small">
                <StatusLabel kind={CONNECTION_HEALTH_LAMP[health]}>
                  {t(`integrations.health.${health}`)}
                </StatusLabel>
              </span>
            </div>
            <p className="flex flex-wrap gap-x-2 text-small text-ink-2">
              {facts.map((fact, index) => (
                <span key={fact} className="inline-flex gap-x-2">
                  {index > 0 ? <span aria-hidden className="text-muted-foreground">·</span> : null}
                  <span>{fact}</span>
                </span>
              ))}
            </p>
            {connection.base_url ? (
              <p className="truncate font-data text-figure text-ink-2">
                {connection.base_url}
              </p>
            ) : null}
            <p className="text-small text-muted-foreground" title={formatExactDateTime(connection.created_at)}>
              {t("integrations.connectedBy", {
                name: connectedByName,
                date: formatShortDate(connection.created_at),
              })}
              <span className="sr-only"> ({formatExactDateTime(connection.created_at)})</span>
            </p>
            {connection.last_error ? (
              <div className="max-w-[65ch] space-y-0.5 pt-1 text-small">
                <p className="text-failure">{connection.last_error}</p>
                <p className="text-ink-2">{t("integrations.failingRecovery")}</p>
              </div>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {isAdmin && confirming ? (
              <>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleConfirmDelete}
                  disabled={deleteConnection.isPending}
                >
                  {t("integrations.deleteConnection")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirming(false)}
                  disabled={deleteConnection.isPending}
                >
                  {t("common.cancel")}
                </Button>
              </>
            ) : (
              <>
                {/* Visible-but-disabled for members (matching the panel CTAs);
                    delete stays admin-only hidden — a control you can never
                    use for a destructive act is noise, not information. */}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleVerify}
                  disabled={!isAdmin || verifyConnection.isPending}
                  aria-label={t(
                    verifyConnection.isPending ? "integrations.verifyingNamed" : "integrations.verifyNamed",
                    { name },
                  )}
                >
                  {verifyConnection.isPending
                    ? t("integrations.verifying")
                    : t("integrations.verify")}
                </Button>
                {isAdmin ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirming(true)}
                    aria-label={t("integrations.disconnectNamed", { name })}
                  >
                    {t("integrations.deleteConnection")}
                  </Button>
                ) : null}
              </>
            )}
          </div>
        </div>

        {connection.provider === "github" &&
        connection.auth_kind === "pat" &&
        connection.scopes_confirmed === false ? (
          <GitHubTokenGuidance headingLevel="h4" />
        ) : null}

        {checks ? (
          <div className="space-y-2 border-l border-control pl-4">
            <h4 className="text-small font-semibold text-ink-2">
              {t("integrations.checksTitle")}
            </h4>
            <ul role="list" className="space-y-2">
              {checks.map((check) => (
                <li
                  key={check.name}
                  data-testid="connection-check"
                  data-ok={check.ok}
                  className="flex items-start gap-2 text-small"
                >
                  <Lamp kind={check.ok ? "done" : "failure"} className="mt-[0.3em]" />
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-foreground">
                      {/* Backend check names use ":" (scope:repo), which is
                          i18next's NAMESPACE separator — keys hold "_" and the
                          name is normalized here, or lookup silently falls
                          through to the raw key. */}
                      {t(
                        `integrations.checkName.${check.name.replace(/:/g, "_")}`,
                        { defaultValue: check.name },
                      )}
                      <span className="sr-only">
                        {", "}
                        {t(check.ok ? "integrations.checkPassed" : "integrations.checkFailed")}
                      </span>
                    </p>
                    <p className={check.ok ? "text-ink-2" : "text-failure"}>{check.guidance}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Row>
  );
}
