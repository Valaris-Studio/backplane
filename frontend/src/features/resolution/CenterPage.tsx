// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { accessLost } from "./drafts";
import { Button } from "@/components/ui/button";
import { useCenter, type SectionName, type WatchStatus } from "./api";

export function useCenterPage<S extends SectionName>(
  owner: string,
  workspace: string,
  section: S,
  status: WatchStatus = "active",
) {
  const [cursor, navigate] = useState<string>();
  const query = useCenter(owner, workspace, status, section, cursor);
  const page =
    query.isSuccess && query.isFetchedAfterMount
      ? query.data[section]
      : undefined;
  return {
    page,
    cursor,
    navigate,
    error: query.error,
    loading: query.isPending || (query.isFetching && !page),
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
    <div className="flex gap-2">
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

export function PageStatus({
  loading,
  unsupported,
  error,
  denied,
}: {
  loading: boolean;
  error?: unknown;
  denied?: boolean;
  unsupported?: boolean;
}) {
  const { t } = useTranslation();
  let message = "resolution.readFailed";
  if (loading) message = "common.loading";
  else if (denied || accessLost(error))
    message = "resolution.accessUnavailable";
  else if (unsupported) message = "resolution.unsupported";
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {t(message)}
    </p>
  );
}
