// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Maximize2, Minimize2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Panels } from "@/components/layout/PanelLayout";
import { RichTextRenderer } from "@/components/shared/RichTextRenderer";
import { Prose } from "@/components/signal";
import { api } from "@/lib/api";
import { resolutionKeys } from "@/lib/query-keys";
import type { Card } from "@/types/kanban";
import type { Note } from "@/types/note";
import { privateFreshness, type Decision } from "./api";
import { PageStatus } from "./CenterPage";
import { decisionOrigin, sourcePath } from "./decision-links";
import { accessLost } from "./drafts";

export function useDecisionReference(owner: string, workspaceId: string, board: string | null, item?: Decision) {
  return useQuery({
    ...privateFreshness,
    enabled: !!item,
    queryKey: resolutionKeys.reference(owner, workspaceId, board, item?.source_type, item?.source_id, item?.id),
    queryFn: async ({ signal }) => {
      if (!item) throw new Error("Missing decision");
      const base = "/workspaces/" + sourcePath(item.workspace, board);
      const id = encodeURIComponent(item.source_id);
      try {
        if (item.source_type === "note") {
          const { data } = await api.get<Note>(base + "/notes/" + id, { signal });
          if (!data.id) throw new Error("Missing note detail");
          if (data.id !== item.source_id || data.workspace_id !== workspaceId || data.board_id !== board)
            return null;
          return { title: data.title, content: data.content };
        }
        const { data } = await api.get<Card & { board_id: string }>(base + "/cards/" + id, { signal });
        if (!data.id) throw new Error("Missing card detail");
        if (data.id !== item.source_id || !board || data.board_id !== board) return null;
        return { title: data.title, content: data.description };
      } catch (error) {
        // A failed background read normally keeps its previous body cached.
        if (!signal.aborted && accessLost(error)) return null;
        throw error;
      }
    },
  });
}

const tool = "inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-sm text-ink-2 hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]";

export function DecisionReference({ source, item, board, panels }: {
  source: ReturnType<typeof useDecisionReference>;
  item: Decision;
  board: string | null;
  panels: Panels;
}) {
  const { t } = useTranslation();
  const expanded = panels.expanded === 2;
  const expand = t(expanded ? "resolutionPanels.reduce" : "resolutionPanels.expand");
  const original = t("resolutionPanels.original");
  const hide = t(item.source_type === "note" ? "resolutionPanels.hideNote" : "resolutionPanels.hideCard");
  const body = source.isSuccess && source.isFetchedAfterMount ? source.data : null;
  return (
    <div className="min-h-full bg-paper">
      <div className="sticky top-0 z-[1] flex items-center gap-[4px] border-y border-paper-rule bg-paper px-[12px] py-[8px]">
        <span className="mr-auto text-small font-semibold text-ink-2">{panels.labels[2]}</span>
        <a href={decisionOrigin(item, board)} target="_blank" rel="noreferrer" aria-label={original} title={original} className={tool}>
          <ArrowUpRight aria-hidden className="size-[17px]" />
        </a>
        {panels.isDesktop && (
          <>
            <button className={tool} aria-label={expand} title={expand} onClick={() => panels.toggleExpanded(2)}>
              {expanded ? <Minimize2 className="size-[16px]" /> : <Maximize2 className="size-[16px]" />}
            </button>
            {!expanded && (
              <button className={tool} aria-label={hide} title={hide} onClick={() => {
                panels.hide(2);
                requestAnimationFrame(() => {
                  const answer = document.getElementById(panels.id + "1");
                  (answer?.querySelector("textarea") ?? answer?.querySelector("a"))?.focus();
                });
              }}>
                <X className="size-[16px]" />
              </button>
            )}
          </>
        )}
      </div>
      <div className="mx-auto max-w-[740px] px-[18px] pt-[18px] pb-[32px] @min-[480px]:px-[32px] [overflow-wrap:anywhere]">
        {body ? (
          <>
            <h2 className="mb-4 font-display text-section font-semibold">{body.title}</h2>
            <Prose>
              {body.content
                ? <RichTextRenderer key={body.content} ariaLabel={body.title} content={body.content} className="[&_pre]:overflow-x-auto [&_table]:max-w-full" />
                : <p>{t("resolutionPanels.empty")}</p>}
            </Prose>
          </>
        ) : (
          <PageStatus loading={!source.isError} error={source.error} onRetry={() => void source.refetch()} retrying={source.isFetching} />
        )}
      </div>
    </div>
  );
}
