// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { resolutionKeys } from "@/lib/query-keys";
import { privateFreshness, useDecisionRefresh } from "@/features/resolution/api";
import type { Workspace } from "@/types/workspace";

interface QuestionCounts {
  status: "complete";
  checked_at: string;
  total: number;
  counts: Record<string, number>;
}

export function useWorkspaceQuestionCounts(owner: string | null, workspaces?: Workspace[]) {
  const membership = (workspaces ?? []).map(w => w.slug).sort();
  const key = resolutionKeys.questionCounts(owner ?? "", membership);
  useDecisionRefresh(key);
  const enabled = !!owner && membership.length > 0;
  const query = useQuery({
    ...privateFreshness,
    queryKey: key,
    enabled,
    queryFn: async ({ signal }) => {
      const { data } = await api.get<QuestionCounts>("/me/resolution-center/question-counts", { signal });
      const { counts, total, status, checked_at } = data;
      // Membership and counts are independent reads. Never infer a zero for
      // a missing space or rank the directory using a partial response.
      if (status !== "complete" || !Number.isFinite(Date.parse(checked_at)) ||
          !counts || Object.keys(counts).length !== membership.length ||
          membership.some(slug => !Object.hasOwn(counts, slug)) ||
          Object.values(counts).some(n => !Number.isSafeInteger(n) || n < 0) ||
          Object.values(counts).reduce((sum, n) => sum + n, 0) !== total) {
        throw new Error("Incomplete workspace question counts");
      }
      return counts;
    },
  });
  return {
    counts: enabled && query.isSuccess && query.isFetchedAfterMount ? query.data : undefined,
    loading: enabled && query.isLoading,
    failed: enabled && query.isError,
    retry: query.refetch,
  };
}
