// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { accessLost, ResolutionDraftContext } from "./drafts";
import { EmptyState } from "@/components/layout/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { useCenter, type SectionName, type WatchStatus } from "./api";

export function useCenterPage<S extends SectionName>(
  owner: string,
  workspace: string,
  section: S,
  status: WatchStatus = "active",
) {
  const drafts = useContext(ResolutionDraftContext);
  const decisions = section !== "approvals" && section !== "watches";
  const pages = decisions ? drafts?.cursors : undefined;
  const key = JSON.stringify([owner, workspace, section]);
  const [cursor, setCursor] = useState(() => pages?.get(key));
  function navigate(next?: string) {
    if (next) pages?.set(key, next);
    else pages?.delete(key);
    setCursor(next);
  }
  const query = useCenter(owner, workspace, status, section, cursor);
  const page =
    query.isSuccess && query.isFetchedAfterMount
      ? query.data[section]
      : undefined;
  // The last row on a continuation page can close while earlier rows remain.
  const exhausted = decisions && !!cursor && page?.status === "complete"
    && page.items.length === 0 && page.total !== 0;
  useEffect(() => {
    if (exhausted) {
      pages?.delete(key);
      setCursor(undefined);
    }
  }, [exhausted, pages, key]);
  return {
    page: exhausted ? undefined : page,
    cursor,
    navigate,
    error: query.error,
    retry: () => void query.refetch(),
    retrying: query.isFetching,
    loading: exhausted || query.isPending || (query.isFetching && !page),
    next: page?.status === "truncated" ? page.next_cursor : undefined,
  };
}

export function PageControls({
  cursor,
  next,
  navigate,
}: {
  cursor?: string;
  next?: string;
  navigate: (cursor?: string) => void;
}) {
  const { t } = useTranslation();
  if (!cursor && !next) return null;
  return (
    <div className="flex gap-2 pt-3">
      {cursor && (
        <Button size="sm" variant="outline" onClick={() => navigate()}>
          {t("resolution.first")}
        </Button>
      )}
      {next && (
        <Button size="sm" variant="outline" onClick={() => navigate(next)}>
          {t("resolution.next")}
        </Button>
      )}
    </div>
  );
}

const LOADING_ROWS = 2;

// Loading, failed, out of reach or not offered: the product's one shape for each (comp 09).
// Inside a section the heading is an h3; standing in for the page's content, an h2.
export function PageStatus({
  loading,
  unsupported,
  error,
  denied,
  onRetry,
  retrying,
  headingLevel = 3,
}: {
  loading: boolean;
  error?: unknown;
  denied?: boolean;
  unsupported?: boolean;
  onRetry?: () => void;
  retrying?: boolean;
  headingLevel?: 2 | 3;
}) {
  const { t } = useTranslation();
  if (loading)
    return (
      <SkeletonRegion label={t("resolution.loading")} className="grid">
        {Array.from({ length: LOADING_ROWS }, (_, row) => (
          <div key={row} className="grid gap-[8px] border-b border-border py-[12px]">
            <Skeleton className="h-[14px] w-1/3" />
            <Skeleton className="h-[18px] w-3/4" />
            <Skeleton className="h-[12px] w-1/4" />
          </div>
        ))}
      </SkeletonRegion>
    );
  if (denied || accessLost(error))
    return (
      <EmptyState
        headingLevel={headingLevel}
        title={t("resolution.accessUnavailableTitle")}
        description={t("resolution.accessUnavailable")}
      />
    );
  if (unsupported)
    return (
      <EmptyState
        headingLevel={headingLevel}
        title={t("resolution.unsupportedTitle")}
        description={t("resolution.unsupported")}
      />
    );
  return (
    <EmptyState
      variant="error"
      headingLevel={headingLevel}
      title={t("resolution.readFailedTitle")}
      description={t("resolution.readFailed")}
      onRetry={onRetry}
      retrying={retrying}
    />
  );
}
