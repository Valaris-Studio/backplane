// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { isApiError } from "@/lib/api-error";
import { mcpConnectKeys } from "@/lib/query-keys";
import type { McpGrantableWorkspace, McpWorkspaceChoice } from "@/types/mcp-connection";

export interface McpConsentClient {
  client_id: string;
  name: string | null;
  uri: string | null;
  redirect_host: string;
}

export interface McpConsentAccount {
  id: string;
  email: string;
  name: string | null;
}

export type McpConsentWorkspace = McpGrantableWorkspace;

export interface McpConsentRequest {
  client: McpConsentClient;
  account: McpConsentAccount;
  requested_scopes: string[];
  workspaces: McpConsentWorkspace[];
}

export type McpConsentDecision =
  | {
      decision: "approve";
      account_id: string;
      workspaces: McpWorkspaceChoice[];
      scopes: string[];
    }
  | { decision: "deny"; account_id: string };

const CONSENT = "/mcp/oauth/consent";

export function isAccountChangedError(error: unknown): boolean {
  return isApiError(error) && error.errorCode === "mcp_consent_account_changed";
}

export function useMcpConsent(request: string | null) {
  return useQuery({
    queryKey: mcpConnectKeys.consent(request ?? ""),
    queryFn: async () => {
      const { data } = await api.get<McpConsentRequest>(CONSENT, { params: { request } });
      return data;
    },
    enabled: request !== null,
    retry: false,
    // The screen stays as the person is reviewing it; the decision re-checks
    // the signed-in account server-side (409 account changed).
    refetchOnWindowFocus: false,
  });
}

export function useDecideMcpConsent(request: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (decision: McpConsentDecision) => {
      const { data } = await api.post<{ redirect_to: string }>(CONSENT, { request, ...decision });
      return data;
    },
    // The agent's own callback, usually on a loopback port: outside the SPA.
    onSuccess: ({ redirect_to }) => window.location.assign(redirect_to),
    onError: (error) => {
      if (isAccountChangedError(error)) {
        void queryClient.invalidateQueries({ queryKey: mcpConnectKeys.consent(request) });
      }
    },
  });
}
