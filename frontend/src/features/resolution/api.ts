// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type QueryKey,
  useQuery,
  useQueryClient,
  useMutation,
} from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { api } from "@/lib/api";
import { resolutionKeys } from "@/lib/query-keys";
import { useCachedCurrentUser } from "@/features/notifications/api/use-current-user";
import { useDomainSync } from "@/hooks/useDomainSync";

export type WatchStatus = "active" | "closed";
export interface Decision {
  id: string;
  workspace: string;
  board_id?: string | null;
  source_scope?: "board" | "workspace";
  board_frozen: boolean;
  source_id: string;
  source_type: "card" | "note";
  source_title?: string;
  sent_at?: string;
  responded_at?: string | null;
  sender_id: string;
  responder_id: string;
  sender_name: string;
  responder_name: string;
  question: string;
  can_resolve?: boolean;
  outcome?: "answered" | "declined" | "resolved" | null;
  resolution_note?: string | null;
  answer?: string | null;
  // Older servers omit both: every request they sent came from a person.
  origin?: "person" | "agent";
  // The API key or connection the sender's agent used.
  requested_via?: string | null;
}

// Observe the profile already fetched by the app shell. Older servers omit
// the capability and an authorization error closes owner-scoped controls.
export function useDecisionRequestProfile() {
  const profile = useCachedCurrentUser();
  return profile?.decision_requests_available ? profile : null;
}

export function useDecisionRequestOwner() {
  return useDecisionRequestProfile()?.id ?? null;
}

export { decisionPath, decisionLink, decisionOrigin } from "./decision-links";

export function outcomeAttribution(item: Decision, t: TFunction) {
  if (item.outcome === "resolved")
    return t("decision.resolvedBy", { name: item.sender_name });
  return t(
    item.outcome === "answered" ? "decision.answeredBy" : "decision.declinedBy",
    {
      name: item.responder_name,
    },
  );
}

const AGENT_ATTRIBUTION = {
  toOther: { via: "decision.agentAsked", plain: "decision.agentAskedNoVia" },
  fromOwner: { via: "decision.yourAgentAsked", plain: "decision.yourAgentAskedNoVia" },
  ownerAskedThemself: { via: "decision.yourAgentAskedYou", plain: "decision.yourAgentAskedYouNoVia" },
} as const;

// An agent's request is never worded as one the person sent by hand.
export function agentAttribution(item: Decision, owner: string, t: TFunction) {
  if (item.origin !== "agent") return null;
  const via = item.requested_via?.trim();
  const keys =
    item.sender_id !== owner
      ? AGENT_ATTRIBUTION.toOther
      : item.responder_id === owner
        ? AGENT_ATTRIBUTION.ownerAskedThemself
        : AGENT_ATTRIBUTION.fromOwner;
  return t(via ? keys.via : keys.plain, {
    from: item.sender_name,
    to: item.responder_name,
    via,
  });
}

export type QuestionSection =
  "questions" | "sent_questions" | "paused_questions" | "question_history";
export type SectionName = "watches" | "approvals" | QuestionSection;

interface SourceRef {
  workspace_id: string;
  board_id: string | null;
  entity_type: "card" | "note";
  entity_id: string;
}

export interface MentionSource {
  notification_id: string;
  workspace: string;
  current_title: string;
  source: SourceRef;
  source_revision: string;
  text: string;
}

export interface WatchInput {
  client_request_id?: string;
  notification_id: string;
  source_revision: string;
  selection: string;
  occurrence?: number;
  label: string;
  annotation: string | null;
}

export interface Watch extends WatchInput {
  id: string;
  workspace: string;
  current_title: string;
  status: WatchStatus;
  needs_review: boolean;
  source: SourceRef;
}

export interface Approval {
  approval_id: string;
  workspace: string;
  category: string;
  description: string;
}

export type Section<T> =
  | { status: "complete"; items: T[]; total?: number }
  | { status: "truncated"; items: T[]; next_cursor: string; total?: number }
  | { status: "unavailable" };

type Center = Partial<
  Record<QuestionSection, Section<Decision> | { status: "unsupported" }>
> & {
  checked_at: string;
  watches?: Section<Watch>;
  approvals?: Section<Approval>;
};

// This global route has no single workspace socket. Revalidate while visible
// so another client’s edits and membership loss reach an open private view.
export const privateFreshness = {
  gcTime: 0,
  staleTime: 0,
  refetchInterval: 15_000,
  refetchOnReconnect: "always",
  refetchOnWindowFocus: "always",
  retry: false,
} as const;

export function useCenter(
  owner: string,
  workspace: string,
  status: WatchStatus,
  section: SectionName,
  cursor?: string,
) {
  return useQuery({
    ...privateFreshness,
    queryKey: resolutionKeys.center(owner, workspace, status, section, cursor),
    queryFn: async ({ signal }) =>
      (
        await api.get<Center>("/me/resolution-center", {
          signal,
          params: {
            workspace: workspace || undefined,
            status,
            section,
            cursor,
          },
        })
      ).data,
  });
}

export function useDecisionRefresh(key: QueryKey) {
  useDomainSync("notification", key, { event: "notification.created" });
  useDomainSync("activity.member", key);
  useDomainSync("activity.note", key, { event: "activity.note.deleted" });
  useDomainSync("activity.card", key, { event: "activity.card.deleted" });
  useDomainSync("activity.board", key, { event: "activity.board.deleted" });
  useDomainSync("activity.board", key, {
    event: "activity.board.updated",
    filter: ({ payload }) =>
      payload.message_key === "activity.board.frozen" ||
      payload.message_key === "activity.board.unfrozen",
  });
}

export function useCenterRefresh(owner: string) {
  const client = useQueryClient();
  const key = resolutionKeys.owner(owner);
  useDecisionRefresh(key);
  useDomainSync("approval", key);
  return () => client.invalidateQueries({ queryKey: key });
}

export function useMentionSource(owner: string, id: string) {
  return useQuery({
    ...privateFreshness,
    queryKey: resolutionKeys.source(owner, id),
    queryFn: async ({ signal }) =>
      (
        await api.get<MentionSource>(
          `/me/watch-sources/${encodeURIComponent(id)}`,
          { signal },
        )
      ).data,
  });
}

export type WatchPatch = Partial<
  Pick<Watch, "status" | "label" | "annotation">
> & {
  expected_label?: string;
  expected_annotation?: string | null;
};
type WatchMutation =
  | { method: "post"; data: WatchInput }
  | {
      method: "patch";
      id: string;
      data: WatchPatch;
    }
  | { method: "delete"; id: string };

export function useChangeWatch(owner: string) {
  const client = useQueryClient();
  return useMutation({
    gcTime: 0,
    mutationFn: async (change: WatchMutation) => {
      if (change.method === "post")
        return (await api.post<Watch>("/me/watches", change.data)).data;
      const path = `/me/watches/${encodeURIComponent(change.id)}`;
      if (change.method === "patch")
        return (await api.patch<Watch>(path, change.data)).data;
      await api.delete(path);
    },
    onSettled: () =>
      client.invalidateQueries({ queryKey: resolutionKeys.owner(owner) }),
  });
}
