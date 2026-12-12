// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// API keys have no page of their own: they are a dialog of the account menu,
// which opens it when the URL carries this parameter.
export const ACCOUNT_DIALOG_PARAM = "account";
export const API_KEYS_DIALOG = "api-keys";

export function apiKeysDialogRoute(workspacePath: string): string {
  return `${workspacePath}?${new URLSearchParams({ [ACCOUNT_DIALOG_PARAM]: API_KEYS_DIALOG })}`;
}
