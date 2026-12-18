// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { EmptyState } from "@/components/layout/EmptyState";
import { Row, RowList } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { isApiError } from "@/lib/api-error";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import { resolutionKeys } from "@/lib/query-keys";
import {
  agentAttribution,
  decisionLink,
  decisionPath,
  outcomeAttribution,
  privateFreshness,
  type Decision,
} from "./api";
import { decisionRowBoard } from "./decision-links";

export interface DecisionSource {
  slug: string;
  board: string | null;
  kind: "card" | "note";
  id: string;
  title: string;
}

interface DecisionPage {
  items: Decision[];
  next_cursor?: string | null;
}

function sourcePageKey(source: DecisionSource, owner: string, cursor?: string) {
  return [
    ...resolutionKeys.owner(owner),
    "source-questions",
    decisionPath(source.slug, source.board),
    source.kind,
    source.id,
    cursor,
  ];
}

export function useSourceDecisionHistory(
  source: DecisionSource,
  owner: string,
  cursor?: string,
) {
  const query = useQuery({
    ...privateFreshness,
    queryKey: sourcePageKey(source, owner, cursor),
    queryFn: async ({ signal }) =>
      (
        await api.get<DecisionPage>(decisionPath(source.slug, source.board), {
          signal,
          params: { source_id: source.id, source_type: source.kind, cursor },
        })
      ).data,
  });
  const page =
    query.isSuccess && query.isFetchedAfterMount ? query.data : undefined;
  const items =
    page?.items.filter(
      (row) =>
        row.workspace === source.slug &&
        decisionRowBoard(row) === source.board &&
        row.source_type === source.kind &&
        row.source_id === source.id &&
        (row.sender_id === owner || row.responder_id === owner),
    ) ?? [];
  const inaccessible =
    isApiError(query.error) && [401, 403, 404].includes(query.error.status);
  return { query, items, next: page?.next_cursor, inaccessible };
}

type HistoryProps = { source: DecisionSource; owner: string };

const LOADING_ROWS = 2;

export function SourceDecisionList({ owner, source }: HistoryProps) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [cursor, setCursor] = useState<string>();
  const history = useSourceDecisionHistory(source, owner, cursor);
  // A source can disappear between pages. Recheck the toolbar as soon as
  // a continuation stops returning receipts the participant may still read.
  const checkFirst =
    !!cursor &&
    (history.inaccessible ||
      (history.query.isSuccess &&
        history.query.isFetchedAfterMount &&
        !history.items.length));
  useEffect(() => {
    if (checkFirst)
      void client.invalidateQueries({
        queryKey: sourcePageKey(source, owner),
        exact: true,
      });
  }, [checkFirst, client, owner, source]);
  return (
    <>
      {!history.query.isError && !history.query.isFetchedAfterMount && (
        // Rows already held stay in view; placeholders only stand in for rows not yet read.
        <SkeletonRegion label={t("decision.loadingHistory")} className="grid gap-[8px]">
          {history.items.length
            ? null
            : Array.from({ length: LOADING_ROWS }, (_, row) => (
                <div key={row} className="grid gap-[6px] py-[10px]">
                  <Skeleton className="h-[18px] w-3/4" />
                  <Skeleton className="h-[12px] w-1/3" />
                </div>
              ))}
        </SkeletonRegion>
      )}
      {history.query.isError &&
        (history.inaccessible ? (
          <EmptyState
            headingLevel={3}
            title={t("resolution.accessUnavailableTitle")}
            description={t("resolution.unavailable")}
          />
        ) : (
          <EmptyState
            variant="error"
            headingLevel={3}
            title={t("resolution.readFailedTitle")}
            description={t("resolution.readFailed")}
            action={
              <Button
                type="button"
                variant="outline"
                disabled={history.query.isFetching}
                onClick={() => void history.query.refetch()}
              >
                {t("decision.retryHistory")}
              </Button>
            }
          />
        ))}
      <RowList role="list">
        {history.items.map((row) => (
          <Row key={row.id}>
            <Link
              className="grid gap-1 py-2.5 [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              to={decisionLink(source.slug, source.board, row.id)}
            >
              <span className="font-prose text-[16.5px] leading-[25px] text-foreground">
                {row.question}
              </span>
              <span className="flex flex-wrap gap-x-[8px] text-small text-ink-2">
                <span>
                  {agentAttribution(row, owner, t) ??
                    (row.sender_id === owner
                      ? t("decision.toPerson", { name: row.responder_name })
                      : t("decision.fromPerson", { name: row.sender_name }))}
                </span>
                {row.outcome && <span>{outcomeAttribution(row, t)}</span>}
                {row.sent_at && (
                  <time dateTime={row.sent_at} title={formatExactDateTime(row.sent_at)}>
                    <span aria-hidden="true">{formatWhen(row.sent_at)}</span>
                    <span className="sr-only">{formatExactDateTime(row.sent_at)}</span>
                  </time>
                )}
              </span>
            </Link>
          </Row>
        ))}
      </RowList>
      {(cursor || history.next) && (
        <div className="flex flex-wrap gap-2">
          {cursor && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setCursor(undefined)}
            >
              {t("resolution.first")}
            </Button>
          )}
          {history.next && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCursor(history.next ?? undefined)}
            >
              {t("decision.loadOlder")}
            </Button>
          )}
        </div>
      )}
    </>
  );
}

export function SourceDecisionPicker(props: HistoryProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        {t("decision.viewMany")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="grid-cols-1">
          <DialogTitle>{t("decision.history")}</DialogTitle>
          {open && <SourceDecisionList {...props} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
