// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useCreateCardHotkey } from "../use-create-card-hotkey";

function press(init: KeyboardEventInit & { preventFirst?: boolean }) {
  const { preventFirst, ...eventInit } = init;
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...eventInit });
  if (preventFirst) event.preventDefault();
  document.body.dispatchEvent(event);
}

describe("useCreateCardHotkey", () => {
  it("fires on a bare n", () => {
    const onTrigger = vi.fn();
    renderHook(() => useCreateCardHotkey(true, onTrigger));
    press({ key: "n" });
    expect(onTrigger).toHaveBeenCalledTimes(1);
  });

  it("ignores a key another handler already claimed", () => {
    const onTrigger = vi.fn();
    renderHook(() => useCreateCardHotkey(true, onTrigger));
    press({ key: "n", preventFirst: true });
    expect(onTrigger).not.toHaveBeenCalled();
  });

  it("ignores n while an input method is composing", () => {
    const onTrigger = vi.fn();
    renderHook(() => useCreateCardHotkey(true, onTrigger));
    press({ key: "n", isComposing: true });
    expect(onTrigger).not.toHaveBeenCalled();
  });

  it("ignores a held key repeating", () => {
    const onTrigger = vi.fn();
    renderHook(() => useCreateCardHotkey(true, onTrigger));
    press({ key: "n", repeat: true });
    expect(onTrigger).not.toHaveBeenCalled();
  });

  it("matches modifiers exactly: any modifier means it is not the shortcut", () => {
    const onTrigger = vi.fn();
    renderHook(() => useCreateCardHotkey(true, onTrigger));
    for (const modifier of ["ctrlKey", "metaKey", "altKey", "shiftKey"] as const) {
      press({ key: "n", [modifier]: true });
    }
    expect(onTrigger).not.toHaveBeenCalled();
  });
});
