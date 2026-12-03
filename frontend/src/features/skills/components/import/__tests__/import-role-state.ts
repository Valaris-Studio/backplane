// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Kept free of imports on purpose: each test file's vi.mock factory for
// "@/hooks/useWorkspaceAdmin" loads this module, and anything that pulled the
// dialog in from here would import the module being mocked.
export const roleState = { current: "admin" as string | null };

export const workspaceAdminMock = {
  useWorkspaceAdmin: () => ({
    role: roleState.current,
    isAdmin: roleState.current === "admin" || roleState.current === "owner",
    isLoading: false,
    isError: false,
  }),
};
