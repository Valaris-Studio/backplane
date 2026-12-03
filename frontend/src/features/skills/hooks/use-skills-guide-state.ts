// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useSyncExternalStore } from "react";
import {
  skillsGuideStateKey,
  skillsGuideTrackKey,
} from "@/features/dashboard/utils/onboarding-storage";

export type SkillsGuideState = "expanded" | "collapsed" | "dismissed";
export type SkillsGuideDefaultState = Exclude<SkillsGuideState, "dismissed">;
export type SkillsGuideTrack = "sessions" | "runs";

// Values localStorage refused to take (private mode, quota, blocked storage).
// They win over storage on read so the guide keeps working for the page's
// lifetime; a later successful write drops the entry again.
const unsavedValues = new Map<string, string | null>();
const listeners = new Set<() => void>();

function readGuideValue(key: string): string | null {
  if (unsavedValues.has(key)) return unsavedValues.get(key) ?? null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeGuideValue(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
    unsavedValues.delete(key);
  } catch {
    unsavedValues.set(key, value);
  }
  // "storage" events only fire in OTHER documents, so the page header's button
  // and the panel hear about each other through this set.
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  window.addEventListener("storage", notify);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", notify);
  };
}

function toGuideState(
  stored: string | null,
  defaultState: SkillsGuideDefaultState,
): SkillsGuideState {
  return stored === "expanded" || stored === "collapsed" || stored === "dismissed"
    ? stored
    : defaultState;
}

// `defaultState` is what the guide shows while nothing is stored; it is never
// written. Every caller for a workspace (the panel, the page header's button)
// must pass the same one, or they disagree until someone makes a choice.
export function useSkillsGuideState(
  workspaceSlug: string,
  defaultState: SkillsGuideDefaultState = "expanded",
) {
  const key = skillsGuideStateKey(workspaceSlug);
  const state = toGuideState(
    useSyncExternalStore(subscribe, () => readGuideValue(key)),
    defaultState,
  );

  // Absent means "the default", so expanding only needs a stored value when
  // the default is something else.
  const expand = useCallback(
    () => writeGuideValue(key, defaultState === "expanded" ? null : "expanded"),
    [key, defaultState],
  );
  const collapse = useCallback(() => writeGuideValue(key, "collapsed"), [key]);
  const dismiss = useCallback(() => writeGuideValue(key, "dismissed"), [key]);
  // The header button's action: a dismissed guide comes back open, because
  // reopening it collapsed would look like the button did nothing.
  const toggle = useCallback(() => {
    const current = toGuideState(readGuideValue(key), defaultState);
    if (current === "expanded") collapse();
    else expand();
  }, [key, defaultState, collapse, expand]);

  return { state, expand, collapse, dismiss, toggle };
}

// The track a person picked, or null while they have never picked one, so the
// panel can tell a choice from its own workspace-derived default.
export function useSkillsGuideTrack(workspaceSlug: string) {
  const key = skillsGuideTrackKey(workspaceSlug);
  const stored = useSyncExternalStore(subscribe, () => readGuideValue(key));
  const chosenTrack: SkillsGuideTrack | null =
    stored === "sessions" || stored === "runs" ? stored : null;

  const chooseTrack = useCallback(
    (track: SkillsGuideTrack) => writeGuideValue(key, track),
    [key],
  );

  return { chosenTrack, chooseTrack };
}
