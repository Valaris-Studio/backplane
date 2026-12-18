// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { GitBranch, Lock, Search } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/layout/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import { useConnectionRepositories } from "../api/use-git-connections";
import type { GitConnectionRepository } from "@/types/git";

interface RepositoryPickerDialogProps {
  slug: string;
  connectionId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (repo: GitConnectionRepository) => void;
}

export function RepositoryPickerDialog({
  slug,
  connectionId,
  open,
  onOpenChange,
  onSelect,
}: RepositoryPickerDialogProps) {
  const { t } = useTranslation();
  const reposQuery = useConnectionRepositories(slug, connectionId);
  const [filter, setFilter] = useState("");

  const loadedRepos = reposQuery.data?.pages.flatMap((p) => p.items) ?? [];
  const hasMore = reposQuery.hasNextPage;

  // Filtering is local to the pages already fetched — no query key change, so a
  // keystroke never triggers a request.
  const needle = filter.trim().toLowerCase();
  const repos = needle
    ? loadedRepos.filter((repo) =>
        repo.full_name.toLowerCase().includes(needle),
      )
    : loadedRepos;

  const filteredEverythingOut = needle.length > 0 && repos.length === 0;

  function handleSelect(repo: GitConnectionRepository) {
    onSelect(repo);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("integrations.pickRepository")}</DialogTitle>
          <DialogDescription>
            {t("integrations.pickRepositorySubtitle")}
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            data-testid="repo-picker-filter"
            className="pl-9"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder={t("integrations.filterRepositoriesPlaceholder")}
            aria-label={t("integrations.filterRepositoriesPlaceholder")}
          />
        </div>

        <div className="max-h-[60vh] overflow-y-auto border-t border-border pr-1">
          {reposQuery.isLoading ? (
            <SkeletonRegion label={t("integrations.repositoriesLoading")}>
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="space-y-2 border-b border-border py-3">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-3 w-28" />
                </div>
              ))}
            </SkeletonRegion>
          ) : reposQuery.isError ? (
            <EmptyState
              variant="error"
              headingLevel={3}
              title={t("integrations.repositoriesLoadErrorTitle")}
              description={t("integrations.loadError")}
              onRetry={() => void reposQuery.refetch()}
              retrying={reposQuery.isFetching}
              className="py-4"
            />
          ) : filteredEverythingOut ? (
            <div data-testid={hasMore ? "repo-picker-no-matches-more" : "repo-picker-no-matches"}>
              <EmptyState
                headingLevel={3}
                title={t("integrations.noMatches")}
                description={hasMore ? t("integrations.noMatchesLoadMore") : t("integrations.noMatchesHint")}
                className="py-4"
              />
            </div>
          ) : repos.length === 0 ? (
            <EmptyState
              headingLevel={3}
              title={t("integrations.repositoriesEmpty")}
              description={t("integrations.repositoriesEmptyHint")}
              className="py-4"
            />
          ) : (
            repos.map((repo) => (
              <button
                key={`${repo.provider}:${repo.id}`}
                data-testid="repo-picker-item"
                type="button"
                onClick={() => handleSelect(repo)}
                className="flex min-h-[44px] w-full items-center justify-between gap-3 border-b border-border px-2 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-surface-1 focus-visible:bg-surface-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    <span className="truncate text-row font-semibold text-foreground">
                      {repo.full_name}
                    </span>
                    {repo.private ? (
                      <span className="inline-flex shrink-0 items-center gap-1 text-small text-ink-2">
                        <Lock aria-hidden className="size-3" />
                        {t("integrations.private")}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1 flex items-center gap-3 text-small text-muted-foreground">
                    <span className="inline-flex items-center gap-1 font-data text-figure">
                      <GitBranch aria-hidden className="size-3" />
                      {repo.default_branch}
                    </span>
                    <time dateTime={repo.updated_at} title={formatExactDateTime(repo.updated_at)}>
                      <span>{formatWhen(repo.updated_at)}</span>
                      <span className="sr-only"> ({formatExactDateTime(repo.updated_at)})</span>
                    </time>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>

        {hasMore ? (
          <div className="flex justify-center pt-4">
            <Button
              variant="outline"
              onClick={() => reposQuery.fetchNextPage()}
              disabled={reposQuery.isFetchingNextPage}
            >
              {reposQuery.isFetchingNextPage
                ? t("common.loading")
                : t("integrations.loadMore")}
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
