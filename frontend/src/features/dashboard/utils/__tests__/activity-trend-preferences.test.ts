// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  TREND_PREFERENCE_KEYS,
  useStoredFlag,
} from "../activity-trend-preferences";

const KEY = TREND_PREFERENCE_KEYS.workspaceExpanded;

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TREND_PREFERENCE_KEYS", () => {
  it("keeps each choice apart, in the product's own storage namespace", () => {
    const keys = Object.values(TREND_PREFERENCE_KEYS);

    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(key.startsWith("valaris.")).toBe(true);
  });
});

describe("useStoredFlag", () => {
  it("starts off when this browser never chose", () => {
    const { result } = renderHook(() => useStoredFlag(KEY));

    expect(result.current[0]).toBe(false);
  });

  it("remembers the choice for the next visit", () => {
    const first = renderHook(() => useStoredFlag(KEY));
    act(() => first.result.current[1](true));
    expect(first.result.current[0]).toBe(true);
    first.unmount();

    const next = renderHook(() => useStoredFlag(KEY));

    expect(next.result.current[0]).toBe(true);
    act(() => next.result.current[1](false));
    expect(renderHook(() => useStoredFlag(KEY)).result.current[0]).toBe(false);
  });

  it("does not let one key's choice leak into another", () => {
    const expanded = renderHook(() => useStoredFlag(KEY));
    act(() => expanded.result.current[1](true));

    const open = renderHook(() =>
      useStoredFlag(TREND_PREFERENCE_KEYS.globalOpen),
    );

    expect(open.result.current[0]).toBe(false);
  });

  it("reads anything but a stored true as off", () => {
    window.localStorage.setItem(KEY, "yes");

    expect(renderHook(() => useStoredFlag(KEY)).result.current[0]).toBe(false);
  });

  it("still toggles for this visit when the browser refuses storage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    const { result } = renderHook(() => useStoredFlag(KEY));

    expect(result.current[0]).toBe(false);
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
  });
});
