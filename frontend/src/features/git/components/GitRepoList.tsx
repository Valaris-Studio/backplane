// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, GitBranch, Plus, Rocket } from "lucide-react";
import { CreateGitRepoDialog } from "./CreateGitRepoDialog";
import { GitRepoEditor } from "./GitRepoEditor";
import { RunnerConfigDialog } from "./RunnerConfigDialog";
import { useGitRepos } from "../api/use-git-repos";
import { useGitConnections } from "@/features/integrations/api/use-git-connections";
import { useWorkspaceAdmin } from "@/hooks/useWorkspaceAdmin";
import { FrozenActionTooltip } from "@/features/kanban/components/FrozenActionTooltip";
import { EmptyState } from "@/components/layout/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";
import { Row, RowList } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import type { GitRepo } from "@/types/git";

interface GitRepoListProps {
  slug: string;
  boardId: string;
  isFrozen?: boolean;
}

export function GitRepoList({ slug, boardId, isFrozen = false }: GitRepoListProps) {
  const { t } = useTranslation();
  const { data: repos, isLoading } = useGitRepos(slug, boardId);
  const { isAdmin } = useWorkspaceAdmin(slug);
  const connectionsQuery = useGitConnections(slug);
  const [selectedRepo, setSelectedRepo] = useState<GitRepo | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [runnerConfigOpen, setRunnerConfigOpen] = useState(false);

  // Names the bound credential on the row. Returns null while connections are
  // still loading or when the id points at a connection this member cannot see,
  // so a half-loaded page never names a misleading credential.
  function resolveConnectionLogin(connectionId: string | null): string | null {
    if (!connectionId) return null;
    return (
      connectionsQuery.data?.find((c) => c.id === connectionId)
        ?.account_login ?? null
    );
  }

  if (isLoading) {
    return (
      <SkeletonRegion label={t("gitRepos.loading")} className="space-y-5">
        <Skeleton className="h-[30px] w-64" />
        <div className="border-t border-border">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="space-y-2 border-b border-border py-3">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-3 w-72 max-w-full" />
            </div>
          ))}
        </div>
      </SkeletonRegion>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        slim
        title={t("gitRepos.title")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => setRunnerConfigOpen(true)}>
              <Rocket aria-hidden className="h-4 w-4" />
              {t("runnerConfig.action")}
            </Button>
            <FrozenActionTooltip frozen={isFrozen}>
              <Button onClick={() => setCreateOpen(true)} disabled={isFrozen}>
                <Plus aria-hidden className="h-4 w-4" />
                {t("gitRepos.addRepo")}
              </Button>
            </FrozenActionTooltip>
          </div>
        }
      />

      {!repos?.length ? (
        <EmptyState
          title={t("gitRepos.empty")}
          description={t("gitRepos.emptyHint")}
          action={
            <FrozenActionTooltip frozen={isFrozen}>
              <Button
                onClick={() => setCreateOpen(true)}
                disabled={isFrozen}
              >
                <Plus aria-hidden className="h-4 w-4" />
                {t("gitRepos.addRepo")}
              </Button>
            </FrozenActionTooltip>
          }
        />
      ) : (
        <RowList role="list" aria-label={t("gitRepos.title")} className="border-t border-border">
          {repos.map((repo) => {
            const connectionLogin = resolveConnectionLogin(repo.connection_id);
            const factsId = `git-repo-${repo.id}-facts`;
            const descriptionId = `git-repo-${repo.id}-description`;
            const addressId = `git-repo-${repo.id}-address`;
            const provider = t(`gitRepos.providers.${repo.provider}`);
            // The button is named by the name it shows; everything else the row shows reaches assistive technology as its description.
            const rowDescription = [factsId, repo.description ? descriptionId : null, addressId]
              .filter(Boolean)
              .join(" ");
            return (
              <Row key={repo.id}>
                {/* The edit button is the row; the repository's own link sits beside it. */}
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] items-center gap-x-6 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,auto)]">
                  <div className="relative min-h-[44px] min-w-0 py-2.5 sm:pr-2">
                    {/* Its ::after stretches the hit area over the facts below it. */}
                    <button
                      type="button"
                      aria-describedby={rowDescription}
                      onClick={() => {
                        setSelectedRepo(repo);
                        setEditorOpen(true);
                      }}
                      className="block text-left text-row font-semibold break-words text-foreground after:absolute after:inset-0 after:rounded-sm focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
                    >
                      <span className="sr-only">{t("common.edit")}</span>{" "}
                      {repo.name}
                    </button>
                    <span
                      id={factsId}
                      className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-small text-ink-2"
                    >
                      <span>{provider}</span>
                      <span aria-hidden className="text-muted-foreground">·</span>
                      <span className="inline-flex items-baseline gap-1">
                        <GitBranch aria-hidden className="size-3 self-center text-muted-foreground" />
                        <span className="font-data text-figure">{repo.default_branch}</span>
                      </span>
                      {/* Only named when bound: an unbound repo falls back to
                          the platform token, which is the silent default. */}
                      {connectionLogin ? (
                        <>
                          <span aria-hidden className="text-muted-foreground">·</span>
                          <span>{t("gitRepos.connectionBadge", { login: connectionLogin })}</span>
                        </>
                      ) : null}
                    </span>
                    {repo.description ? (
                      <span
                        id={descriptionId}
                        className="mt-0.5 line-clamp-2 block max-w-[70ch] text-small text-muted-foreground"
                      >
                        {repo.description}
                      </span>
                    ) : null}
                  </div>
                  <a
                    href={repo.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mb-2 inline-flex min-h-[44px] max-w-full min-w-0 items-center gap-1 justify-self-start rounded-sm font-data text-figure text-ink-2 underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:text-foreground hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:mb-0 sm:justify-self-end"
                  >
                    {/* The name says what the link does and still holds the address shown, scheme included. */}
                    <span className="sr-only">
                      {t("gitRepos.openNamed", { name: repo.name, provider })}{" "}
                    </span>
                    <span id={addressId} className="truncate">
                      {repo.url}
                    </span>
                    <ExternalLink aria-hidden className="size-3.5 shrink-0" />
                  </a>
                </div>
              </Row>
            );
          })}
        </RowList>
      )}

      <CreateGitRepoDialog
        slug={slug}
        boardId={boardId}
        open={createOpen}
        onOpenChange={setCreateOpen}
      />

      <RunnerConfigDialog
        slug={slug}
        boardId={boardId}
        open={runnerConfigOpen}
        onOpenChange={setRunnerConfigOpen}
      />

      {selectedRepo ? (
        <GitRepoEditor
          repo={selectedRepo}
          slug={slug}
          boardId={boardId}
          open={editorOpen}
          onOpenChange={setEditorOpen}
          isAdmin={isAdmin}
        />
      ) : null}
    </div>
  );
}
