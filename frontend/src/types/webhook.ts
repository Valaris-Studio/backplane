// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

export type WebhookPayloadFormat = "generic" | "slack" | "teams";

export interface Webhook {
  id: string;
  name: string | null;
  workspace_id: string;
  url: string;
  events: string[];
  payload_format: WebhookPayloadFormat;
  is_active: boolean;
  last_delivered_at: string | null;
  failure_count: number;
  created_by_id: string;
  created_at: string;
  updated_at: string;
}

export interface WebhookCreate {
  id?: string;
  name?: string | null;
  url: string;
  events: string[];
  payload_format: WebhookPayloadFormat;
  secret?: string;
}

export type WebhookUpdate = Partial<Omit<WebhookCreate, "id">> & {is_active?: boolean};

export interface WebhookTestResult {
  delivered: boolean;
  status_code: number | null;
}
