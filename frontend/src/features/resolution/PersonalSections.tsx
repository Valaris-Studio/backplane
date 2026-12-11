// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { extractPlainText } from "@/lib/text-utils";
import { useResolutionDrafts } from "./drafts";
import { PageControls, PageStatus, useCenterPage } from "./CenterPage";
import { WatchRow } from "./WatchRow";
import type { WatchStatus } from "./api";

type Props = {
  owner: string;
  workspace: string;
  visibleWorkspaces: Set<string>;
};

export function PrivateWatches(props: Props) {
  const { t } = useTranslation();
  const drafts = useResolutionDrafts();
  const [status, setStatus] = useState(drafts.status);
  return (
    <section aria-labelledby="watches-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="watches-title" className="text-xl font-semibold">
          {t("resolution.privateWatches")}
        </h2>
        <div className="flex gap-1">
          {(["active", "closed"] as const).map((value) => (
            <Button
              key={value}
              size="sm"
              variant={status === value ? "secondary" : "ghost"}
              aria-pressed={status === value}
              onClick={() => {
                drafts.status = value;
                setStatus(value);
              }}
            >
              {t(`resolution.${value}`)}
            </Button>
          ))}
        </div>
      </div>
      <WatchPage key={status} {...props} status={status} />
    </section>
  );
}

function WatchPage({
  owner,
  workspace,
  status,
  visibleWorkspaces,
}: Props & { status: WatchStatus }) {
  const { t } = useTranslation();
  const drafts = useResolutionDrafts();
  const { page, error, loading, ...paging } = useCenterPage(
    owner,
    workspace,
    "watches",
    status,
  );
  useEffect(() => {
    if (page?.status !== "complete" || paging.cursor) return;
    const ids = new Set(page.items.map((row) => row.id));
    for (const [id, edit] of drafts.edits) {
      if (
        edit.status === status &&
        (!workspace || edit.workspace === workspace) &&
        !ids.has(id)
      )
        drafts.edits.delete(id);
    }
  }, [page, paging.cursor, drafts, status, workspace]);
  const rows =
    page && "items" in page
      ? page.items.filter((w) => visibleWorkspaces.has(w.workspace))
      : undefined;
  return (
    <>
      {rows ? (
        rows.length ? (
          <ul className="divide-y divide-border">
            {rows.map((watch) => (
              <WatchRow key={watch.id} watch={watch} owner={owner} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t(
              status === "active"
                ? "resolution.emptyActive"
                : "resolution.emptyClosed",
            )}
          </p>
        )
      ) : (
        <PageStatus loading={loading} error={error} />
      )}
      <PageControls {...paging} />
    </>
  );
}

export function SharedApprovals({
  owner,
  workspace,
  visibleWorkspaces,
}: Props) {
  const { t } = useTranslation();
  const { page, error, loading, ...paging } = useCenterPage(
    owner,
    workspace,
    "approvals",
  );
  const rows =
    page && "items" in page
      ? page.items.filter((a) => visibleWorkspaces.has(a.workspace))
      : undefined;
  return (
    <section aria-labelledby="approvals-title" className="space-y-3">
      <h2 id="approvals-title" className="text-xl font-semibold">
        {t("resolution.sharedApprovals")}
      </h2>
      {rows ? (
        rows.length ? (
          <ul className="divide-y divide-border">
            {rows.map((approval) => (
              <li key={approval.approval_id} className="space-y-1 py-3">
                <p className="text-xs text-muted-foreground">
                  {approval.workspace} ·{" "}
                  {t(`approvals.category.${approval.category}`, {
                    defaultValue: approval.category,
                  })}
                </p>
                <Link
                  className="break-words text-sm font-medium text-primary hover:underline"
                  to={`/${encodeURIComponent(approval.workspace)}/approvals?approval=${encodeURIComponent(approval.approval_id)}`}
                >
                  {extractPlainText(approval.description)}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("resolution.emptyApprovals")}
          </p>
        )
      ) : (
        <PageStatus loading={loading} error={error} />
      )}
      <PageControls {...paging} />
    </section>
  );
}
