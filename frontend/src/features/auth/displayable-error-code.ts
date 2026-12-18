// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Error codes arrive in links anyone can craft (/login?code=, /-/connect?error=).
// Backplane only ever sends one token of letters, digits, "_" or "-", at most
// 64 long (backend/app/routers/auth/oidc.py, _error_redirect), so only that
// shape is repeated on screen: anything else would let a link put its own
// sentence into one of our messages.
const DISPLAYABLE_ERROR_CODE = /^[A-Za-z0-9_-]{1,64}$/;

export function isDisplayableErrorCode(value: string | null): value is string {
  return value !== null && DISPLAYABLE_ERROR_CODE.test(value);
}
