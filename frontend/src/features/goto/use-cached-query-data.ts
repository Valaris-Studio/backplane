// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { hashKey, useQueryClient, type QueryKey } from "@tanstack/react-query";

// Reads what a page already fetched, never fetching itself: the chrome names
// places from the cache so it adds no request to any page. Subscribing to the
// cache (not adding an observer) leaves the owning query's options untouched.
export function useCachedQueryData<T>(queryKey: QueryKey | null): T | undefined {
  const client = useQueryClient();
  const queryHash = useMemo(() => (queryKey ? hashKey(queryKey) : null), [queryKey]);
  const subscribe = useCallback(
    (notify: () => void) =>
      client.getQueryCache().subscribe((event) => {
        if (event.query.queryHash === queryHash) notify();
      }),
    [client, queryHash],
  );
  const snapshot = useCallback(
    () => (queryKey ? client.getQueryData<T>(queryKey) : undefined),
    // queryHash stands for queryKey: a new array with the same parts is the same key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [client, queryHash],
  );
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
