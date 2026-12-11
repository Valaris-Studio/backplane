// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDomainSync } from "@/hooks/useDomainSync";
import { api } from "@/lib/api";
import { ApiError, isApiError } from "@/lib/api-error";
import { webhookKeys } from "@/lib/query-keys";
import type { Webhook, WebhookCreate, WebhookTestResult, WebhookUpdate } from "@/types/webhook";

function webhookPath(slug: string, id?: string) {
  const base = `/workspaces/${encodeURIComponent(slug)}/webhooks`;
  return id ? `${base}/${encodeURIComponent(id)}` : base;
}

function destinationOrigin(url: string) {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

export function useWebhooks(slug: string) {
  useDomainSync("webhook", webhookKeys.list(slug), { event: "webhook.changed", maxWaitMs: 2000 });
  return useQuery({
    queryKey: webhookKeys.list(slug),
    queryFn: async ({ signal }) => {
      const { data } = await api.get<Webhook[]>(webhookPath(slug), { signal });
      // Slack and Teams embed credentials in their paths or query strings.
      return data.map(hook => ({ ...hook, url: destinationOrigin(hook.url) }));
    },
    enabled: Boolean(slug),
    retry: false,
  });
}

export function useWebhookEvents(slug: string) {
  return useQuery({
    queryKey: webhookKeys.events(slug),
    queryFn: async ({ signal }) => {
      const { data } = await api.get<string[]>(`${webhookPath(slug)}/events`, { signal });
      return data;
    },
    enabled: Boolean(slug),
  });
}

async function finishWebhookWrite(request: Promise<unknown>): Promise<void> {
  try {
    await request;
  } catch (error) {
    const status = isApiError(error) ? error.status : 0;
    const errorCode = isApiError(error) ? error.errorCode : undefined;
    throw new ApiError("Webhook request failed", status, undefined, { errorCode });
  }
}

function useWebhookWrite<T>(slug: string, send: (input: T) => Promise<unknown>) {
  const client = useQueryClient();
  // A request body may contain two credentials. Retain only the sanitized
  // promise in mutation state, including when the server echoes invalid input.
  const mutation = useMutation({
    mutationFn: ({ request }: { request: Promise<void>; slug: string }) => request,
    networkMode: "always",
    retry: false,
    onSuccess: (_, variables) => client.invalidateQueries({ queryKey: webhookKeys.list(variables.slug) }),
  });
  return {
    isPending: mutation.isPending,
    isError: mutation.isError,
    reset: mutation.reset,
    mutate: (input: T, options?: {onSuccess?: () => void}) =>
      mutation.mutate({ request: finishWebhookWrite(send(input)), slug }, options),
    mutateAsync: (input: T) => mutation.mutateAsync({ request: finishWebhookWrite(send(input)), slug }),
  };
}

export function useCreateWebhook(slug: string) {
  return useWebhookWrite(slug, (data: WebhookCreate) => api.post(webhookPath(slug), data));
}

export function useUpdateWebhook(slug: string) {
  return useWebhookWrite(slug, ({ id, data }: { id: string; data: WebhookUpdate }) =>
    api.patch(webhookPath(slug, id), data));
}

export function useDeleteWebhook(slug: string) {
  return useWebhookWrite(slug, (id: string) => api.delete(webhookPath(slug, id)));
}

export function useTestWebhook(slug: string) {
  return useMutation({
    mutationFn: async ({ id }: Pick<Webhook, "id" | "updated_at">) => {
      const { data } = await api.post<WebhookTestResult>(`${webhookPath(slug, id)}/test`);
      return data;
    },
    retry: false,
  });
}
