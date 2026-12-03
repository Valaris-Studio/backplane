// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { isApiError } from "@/lib/api-error";
import { skillKeys } from "@/lib/query-keys";
import {
  isSkillImportReceipt,
  type SkillDetail,
  type SkillImportAnswer,
  type SkillImportListing,
  type SkillSourcesResponse,
  type SkillUpstreamCheck,
} from "@/types/skill";

const SOURCES_STALE_MS = 10 * 60 * 1000;

export function useSkillSources(slug: string) {
  return useQuery({
    queryKey: skillKeys.sources(slug),
    enabled: slug !== "",
    queryFn: async () => {
      const { data } = await api.get<SkillSourcesResponse>(
        `/workspaces/${slug}/skill-sources`,
      );
      return data;
    },
    staleTime: SOURCES_STALE_MS,
    // A backend from before the route existed answers 404 for good: retrying
    // only delays the moment the library settles without the section.
    retry: false,
  });
}

function importRoute(slug: string) {
  return `/workspaces/${slug}/skills/import`;
}

function withoutUnsetFields(body: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(body).filter(
      ([, value]) => value !== null && value !== undefined,
    ),
  );
}

export interface DiscoverSkillsVariables {
  source: string;
  ref?: string | null;
  signal?: AbortSignal;
}

/** Lists the skills a repository holds. Writes nothing, but spends one unit
 * of the caller's import budget, so it is never sent without being asked. */
export function useDiscoverSkills(slug: string) {
  return useMutation({
    mutationFn: async ({ source, ref, signal }: DiscoverSkillsVariables) => {
      const { data } = await api.post<SkillImportListing>(
        importRoute(slug),
        withoutUnsetFields({ source, ref }),
        { signal },
      );
      return data;
    },
  });
}

export interface ImportSkillVariables extends DiscoverSkillsVariables {
  // Absent only when `source` is a link that already names the skill folder.
  path?: string;
  slug?: string;
  exclude?: string[];
}

export function useImportSkill(slug: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      source,
      ref,
      path,
      slug: skillSlug,
      exclude,
      signal,
    }: ImportSkillVariables) => {
      // A link the backend reads as a whole repository answers with a
      // listing instead of a receipt.
      const { data } = await api.post<SkillImportAnswer>(
        importRoute(slug),
        withoutUnsetFields({ source, ref, path, slug: skillSlug, exclude }),
        { signal },
      );
      return data;
    },
    // On the hook, not at the call site: a draft that lands after the dialog
    // was closed still has to show up in the list.
    onSuccess: (answer) => {
      if (isSkillImportReceipt(answer) && answer.status !== "unchanged") {
        queryClient.invalidateQueries({ queryKey: skillKeys.all(slug) });
      }
    },
  });
}

const UPSTREAM_CHECK_SUPERSEDED = "upstream_check_superseded";

export function upstreamCheckMutationKey(slug: string, skillSlug: string) {
  return ["skills", slug, skillSlug, "upstream-check"] as const;
}

/** Compares an imported skill with its source on GitHub. Spends one unit of
 * the caller's import budget, so it is only ever sent on request. */
export function useCheckSkillUpstream(slug: string, skillSlug: string) {
  const queryClient = useQueryClient();
  return useMutation({
    // Keyed so a pane reopened while a check is in flight knows about it.
    mutationKey: upstreamCheckMutationKey(slug, skillSlug),
    mutationFn: async () => {
      const { data } = await api.post<SkillUpstreamCheck>(
        `/workspaces/${slug}/skills/${skillSlug}/upstream-check`,
      );
      return data;
    },
    // The server stores the answer on the skill: writing it into the cached
    // read saves a refetch and agrees with what the next read returns.
    onSuccess: (check) => {
      queryClient.setQueryData<SkillDetail>(
        skillKeys.detail(slug, skillSlug),
        (detail) => (detail ? { ...detail, upstream_check: check } : detail),
      );
    },
    // The skill changed while GitHub was read: the stored answer on screen
    // may be older than the one the server now holds.
    onError: (error) => {
      if (isApiError(error) && error.errorCode === UPSTREAM_CHECK_SUPERSEDED) {
        void queryClient.invalidateQueries({
          queryKey: skillKeys.detail(slug, skillSlug),
        });
      }
    },
  });
}

export function useDiscardSkillDraft(slug: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      skillSlug,
      version,
    }: {
      skillSlug: string;
      version: number;
    }) => {
      try {
        await api.delete(
          `/workspaces/${slug}/skills/${skillSlug}/versions/${version}`,
        );
      } catch (error) {
        // Someone else already discarded it: the outcome the person asked for.
        if (!(isApiError(error) && error.status === 404)) throw error;
      }
    },
    // Discarding a skill's only draft empties it and drops its bindings on
    // every board; the answer does not say which kind of discard it was.
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: skillKeys.all(slug) });
      queryClient.invalidateQueries({ queryKey: skillKeys.everyBoard(slug) });
      queryClient.invalidateQueries({
        queryKey: skillKeys.bindingsOfEveryBoard(slug),
      });
    },
  });
}
