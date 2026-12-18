// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { EmptyState } from "@/components/layout/EmptyState";
import { Row, RowList, SectionHeading, StatusLabel } from "@/components/signal";
import { cn } from "@/lib/utils";
import { extractPlainText } from "@/lib/text-utils";
import { useResolutionDrafts } from "./drafts";
import { PageControls, PageStatus, useCenterPage } from "./CenterPage";
import { WatchRow } from "./WatchRow";
import type { WatchStatus } from "./api";

const SEGMENT =
  "inline-flex h-[28px] items-center rounded-[var(--radius-cap)] px-[10px] text-small pointer-coarse:min-h-[44px] transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const SEGMENT_ON = "bg-surface-1 font-bold text-foreground shadow-[inset_0_0_0_1px_var(--color-control)]";
const SEGMENT_OFF = "font-medium text-ink-2 hover:bg-accent hover:text-foreground";

// The name is the row's one target; its ::after covers the whole row.
const STRETCHED_TITLE_LINK =
  "text-row font-semibold text-foreground [overflow-wrap:anywhere] decoration-control underline-offset-4 hover:underline focus-visible:outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring";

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
    <section aria-labelledby="watches-title" className="grid min-w-0 gap-1">
      <SectionHeading
        id="watches-title"
        title={t("resolution.privateWatches")}
        actions={
          <div className="flex gap-0.5">
            {(["active", "closed"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={status === value}
                onClick={() => {
                  drafts.status = value;
                  setStatus(value);
                }}
                className={cn(SEGMENT, status === value ? SEGMENT_ON : SEGMENT_OFF)}
              >
                {t(`resolution.${value}`)}
              </button>
            ))}
          </div>
        }
      />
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
  const { page, error, loading, retry, retrying, ...paging } = useCenterPage(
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
          <RowList role="list">
            {rows.map((watch) => (
              <WatchRow key={watch.id} watch={watch} owner={owner} />
            ))}
          </RowList>
        ) : (
          <EmptyState
            headingLevel={3}
            title={t(status === "active" ? "resolution.emptyActive" : "resolution.emptyClosed")}
            description={t(status === "active" ? "resolution.emptyActiveBody" : "resolution.emptyClosedBody")}
          />
        )
      ) : (
        <PageStatus loading={loading} error={error} onRetry={retry} retrying={retrying} />
      )}
      <PageControls {...paging} />
    </>
  );
}

export function SharedApprovals({
  owner,
  workspace,
  visibleWorkspaces,
  workspaceNames,
}: Props & { workspaceNames: ReadonlyMap<string, string> }) {
  const { t } = useTranslation();
  const { page, error, loading, retry, retrying, ...paging } = useCenterPage(
    owner,
    workspace,
    "approvals",
  );
  const rows =
    page && "items" in page
      ? page.items.filter((a) => visibleWorkspaces.has(a.workspace))
      : undefined;
  return (
    <section aria-labelledby="approvals-title" className="grid min-w-0 gap-1">
      <SectionHeading id="approvals-title" title={t("resolution.sharedApprovals")} />
      {rows ? (
        rows.length ? (
          <RowList role="list">
            {rows.map((approval) => (
              <Row key={approval.approval_id}>
                <div className="relative grid min-w-0 gap-[4px] py-[11px]">
                  <Link
                    className={STRETCHED_TITLE_LINK}
                    to={`/${encodeURIComponent(approval.workspace)}/approvals?approval=${encodeURIComponent(approval.approval_id)}`}
                  >
                    {extractPlainText(approval.description)}
                  </Link>
                  <p className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12.5px] leading-[18px]">
                    <StatusLabel kind="waiting">{t("resolution.statusApprovalPending")}</StatusLabel>
                    <span className="text-ink-2">
                      <span>{workspaceNames.get(approval.workspace) ?? approval.workspace}</span>
                      <span aria-hidden="true"> · </span>
                      <span>
                        {t(`approvals.category.${approval.category}`, {
                          defaultValue: approval.category,
                        })}
                      </span>
                    </span>
                  </p>
                </div>
              </Row>
            ))}
          </RowList>
        ) : (
          <EmptyState
            headingLevel={3}
            title={t("resolution.emptyApprovals")}
            description={t("resolution.emptyApprovalsBody")}
          />
        )
      ) : (
        <PageStatus loading={loading} error={error} onRetry={retry} retrying={retrying} />
      )}
      <PageControls {...paging} />
    </section>
  );
}
