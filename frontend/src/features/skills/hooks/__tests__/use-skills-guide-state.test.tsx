// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useSkillsGuideState } from "@/features/skills/hooks/use-skills-guide-state";
import {
  skillsGuideStateKey,
  skillsGuideTrackKey,
} from "@/features/dashboard/utils/onboarding-storage";

// The panel and the page header's "How skills work" button are separate
// components that each call this hook, so everything here is checked through
// the hook alone: what it reads, what it writes, and that two callers agree.

// A fresh workspace per test: the hook may keep an in-memory copy (it has to,
// for browsers that refuse localStorage), and one test must not inherit it.
let workspaceCounter = 0;
function freshWorkspace(): string {
  workspaceCounter += 1;
  return `guide-state-ws-${workspaceCounter}`;
}

const stateKeyOf = (slug: string) => `valaris:skillsGuide:state:${slug}`;

const realLocalStorage = Object.getOwnPropertyDescriptor(window, "localStorage");

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  if (realLocalStorage)
    Object.defineProperty(window, "localStorage", realLocalStorage);
});

describe("skills guide storage keys", () => {
  it("follows the house key shape, one pair per workspace", () => {
    expect(skillsGuideStateKey("acme")).toBe("valaris:skillsGuide:state:acme");
    expect(skillsGuideTrackKey("acme")).toBe("valaris:skillsGuide:track:acme");
  });
});

describe("useSkillsGuideState reading", () => {
  it("is expanded the first time a workspace is opened", () => {
    const slug = freshWorkspace();
    const { result } = renderHook(() => useSkillsGuideState(slug));

    expect(result.current.state).toBe("expanded");
  });

  it.each(["collapsed", "dismissed"] as const)(
    "starts %s when that was stored",
    (stored) => {
      const slug = freshWorkspace();
      window.localStorage.setItem(stateKeyOf(slug), stored);

      const { result } = renderHook(() => useSkillsGuideState(slug));

      expect(result.current.state).toBe(stored);
    },
  );

  it.each(["expanded", "1", "", "COLLAPSED", '{"state":"dismissed"}'])(
    "reads the stored value %j as expanded",
    (stored) => {
      const slug = freshWorkspace();
      window.localStorage.setItem(stateKeyOf(slug), stored);

      const { result } = renderHook(() => useSkillsGuideState(slug));

      expect(result.current.state).toBe("expanded");
    },
  );

  it("follows the workspace when the slug changes under a mounted caller", () => {
    const collapsedWorkspace = freshWorkspace();
    const untouchedWorkspace = freshWorkspace();
    window.localStorage.setItem(stateKeyOf(collapsedWorkspace), "collapsed");

    const { result, rerender } = renderHook(
      ({ slug }) => useSkillsGuideState(slug),
      { initialProps: { slug: collapsedWorkspace } },
    );
    expect(result.current.state).toBe("collapsed");

    rerender({ slug: untouchedWorkspace });

    expect(result.current.state).toBe("expanded");
  });
});

describe("useSkillsGuideState writing", () => {
  it("collapse stores collapsed", () => {
    const slug = freshWorkspace();
    const { result } = renderHook(() => useSkillsGuideState(slug));

    act(() => result.current.collapse());

    expect(result.current.state).toBe("collapsed");
    expect(window.localStorage.getItem(stateKeyOf(slug))).toBe("collapsed");
  });

  it("dismiss stores dismissed", () => {
    const slug = freshWorkspace();
    const { result } = renderHook(() => useSkillsGuideState(slug));

    act(() => result.current.dismiss());

    expect(result.current.state).toBe("dismissed");
    expect(window.localStorage.getItem(stateKeyOf(slug))).toBe("dismissed");
  });

  // Absent means expanded, so expanding clears the key instead of writing a
  // third value that every reader would then have to know about.
  it.each(["collapsed", "dismissed"] as const)(
    "expand from %s clears the stored state",
    (stored) => {
      const slug = freshWorkspace();
      window.localStorage.setItem(stateKeyOf(slug), stored);
      const { result } = renderHook(() => useSkillsGuideState(slug));

      act(() => result.current.expand());

      expect(result.current.state).toBe("expanded");
      expect(window.localStorage.getItem(stateKeyOf(slug))).toBeNull();
    },
  );

  it("leaves the remembered track alone when the state changes", () => {
    const slug = freshWorkspace();
    window.localStorage.setItem(`valaris:skillsGuide:track:${slug}`, "runs");
    const { result } = renderHook(() => useSkillsGuideState(slug));

    act(() => result.current.collapse());
    act(() => result.current.dismiss());
    act(() => result.current.expand());

    expect(
      window.localStorage.getItem(`valaris:skillsGuide:track:${slug}`),
    ).toBe("runs");
  });

  it.each(["collapsed", "dismissed"] as const)(
    "%s survives a remount",
    (target) => {
      const slug = freshWorkspace();
      const first = renderHook(() => useSkillsGuideState(slug));
      act(() =>
        target === "collapsed"
          ? first.result.current.collapse()
          : first.result.current.dismiss(),
      );
      first.unmount();

      const second = renderHook(() => useSkillsGuideState(slug));

      expect(second.result.current.state).toBe(target);
    },
  );

  it("keeps each workspace's state apart", () => {
    const collapsedWorkspace = freshWorkspace();
    const dismissedWorkspace = freshWorkspace();
    const untouchedWorkspace = freshWorkspace();
    const collapsed = renderHook(() => useSkillsGuideState(collapsedWorkspace));
    const dismissed = renderHook(() => useSkillsGuideState(dismissedWorkspace));

    act(() => collapsed.result.current.collapse());
    act(() => dismissed.result.current.dismiss());

    const untouched = renderHook(() => useSkillsGuideState(untouchedWorkspace));
    expect(collapsed.result.current.state).toBe("collapsed");
    expect(dismissed.result.current.state).toBe("dismissed");
    expect(untouched.result.current.state).toBe("expanded");
    expect(
      window.localStorage.getItem(stateKeyOf(untouchedWorkspace)),
    ).toBeNull();
  });
});

describe("useSkillsGuideState with a workspace default", () => {
  it("uses the default when nothing is stored, without storing it", () => {
    const slug = freshWorkspace();
    const { result } = renderHook(() => useSkillsGuideState(slug, "collapsed"));

    expect(result.current.state).toBe("collapsed");
    expect(window.localStorage.getItem(stateKeyOf(slug))).toBeNull();
  });

  it.each(["collapsed", "dismissed"] as const)(
    "lets a stored %s win over an expanded default",
    (stored) => {
      const slug = freshWorkspace();
      window.localStorage.setItem(stateKeyOf(slug), stored);

      const { result } = renderHook(() => useSkillsGuideState(slug, "expanded"));

      expect(result.current.state).toBe(stored);
    },
  );

  // Absent means "the default", so an expand against a collapsed default has
  // to be written down or the next visit would collapse it again.
  it("stores an expand made against a collapsed default", () => {
    const slug = freshWorkspace();
    const first = renderHook(() => useSkillsGuideState(slug, "collapsed"));

    act(() => first.result.current.expand());
    expect(first.result.current.state).toBe("expanded");
    expect(window.localStorage.getItem(stateKeyOf(slug))).toBe("expanded");
    first.unmount();

    const second = renderHook(() => useSkillsGuideState(slug, "collapsed"));
    expect(second.result.current.state).toBe("expanded");
  });

  it("toggle expands from a collapsed default, then collapses", () => {
    const slug = freshWorkspace();
    const { result } = renderHook(() => useSkillsGuideState(slug, "collapsed"));

    act(() => result.current.toggle());
    expect(result.current.state).toBe("expanded");

    act(() => result.current.toggle());
    expect(result.current.state).toBe("collapsed");
  });

  it("brings a dismissed guide back expanded whatever the default", () => {
    const slug = freshWorkspace();
    window.localStorage.setItem(stateKeyOf(slug), "dismissed");
    const { result } = renderHook(() => useSkillsGuideState(slug, "collapsed"));

    act(() => result.current.toggle());

    expect(result.current.state).toBe("expanded");
  });

  it("follows a default that changes while nothing is stored", () => {
    const slug = freshWorkspace();
    const { result, rerender } = renderHook(
      ({ fallback }: { fallback: "expanded" | "collapsed" }) =>
        useSkillsGuideState(slug, fallback),
      { initialProps: { fallback: "expanded" } },
    );
    expect(result.current.state).toBe("expanded");

    rerender({ fallback: "collapsed" });

    expect(result.current.state).toBe("collapsed");
  });

  // The page header's button and the panel are separate callers; given the
  // same default they must agree before anyone has chosen.
  it("keeps two callers with the same default in step", () => {
    const slug = freshWorkspace();
    const headerButton = renderHook(() => useSkillsGuideState(slug, "collapsed"));
    const panel = renderHook(() => useSkillsGuideState(slug, "collapsed"));

    act(() => headerButton.result.current.toggle());

    expect(panel.result.current.state).toBe("expanded");
    expect(headerButton.result.current.state).toBe("expanded");
  });
});

describe("useSkillsGuideState toggle, the header button's action", () => {
  it("collapses an expanded guide and expands a collapsed one", () => {
    const slug = freshWorkspace();
    const { result } = renderHook(() => useSkillsGuideState(slug));

    act(() => result.current.toggle());
    expect(result.current.state).toBe("collapsed");

    act(() => result.current.toggle());
    expect(result.current.state).toBe("expanded");
  });

  // A dismissed guide comes back open: reopening it collapsed would look like
  // the button did nothing.
  it("brings a dismissed guide back expanded", () => {
    const slug = freshWorkspace();
    window.localStorage.setItem(stateKeyOf(slug), "dismissed");
    const { result } = renderHook(() => useSkillsGuideState(slug));

    act(() => result.current.toggle());

    expect(result.current.state).toBe("expanded");
    expect(window.localStorage.getItem(stateKeyOf(slug))).toBeNull();
  });
});

describe("useSkillsGuideState shared between callers", () => {
  // "storage" events only fire in other documents, so the header button and
  // the panel need a same-document link or the button would act on a panel
  // that never hears about it.
  it("tells every mounted caller in the same workspace about a change", () => {
    const slug = freshWorkspace();
    const headerButton = renderHook(() => useSkillsGuideState(slug));
    const panel = renderHook(() => useSkillsGuideState(slug));

    act(() => panel.result.current.dismiss());
    expect(headerButton.result.current.state).toBe("dismissed");

    act(() => headerButton.result.current.toggle());
    expect(panel.result.current.state).toBe("expanded");

    act(() => headerButton.result.current.toggle());
    expect(panel.result.current.state).toBe("collapsed");
  });

  it("does not tell callers in another workspace", () => {
    const hereSlug = freshWorkspace();
    const elsewhereSlug = freshWorkspace();
    const here = renderHook(() => useSkillsGuideState(hereSlug));
    const elsewhere = renderHook(() => useSkillsGuideState(elsewhereSlug));

    act(() => here.result.current.dismiss());

    expect(elsewhere.result.current.state).toBe("expanded");
  });
});

describe("useSkillsGuideState without working storage", () => {
  it("starts expanded when reading throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });

    const slug = freshWorkspace();
    const { result } = renderHook(() => useSkillsGuideState(slug));

    expect(result.current.state).toBe("expanded");
  });

  it("still changes state for the mounted page when writing throws", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    const slug = freshWorkspace();
    const panel = renderHook(() => useSkillsGuideState(slug));
    const headerButton = renderHook(() => useSkillsGuideState(slug));

    act(() => panel.result.current.collapse());
    expect(panel.result.current.state).toBe("collapsed");
    expect(headerButton.result.current.state).toBe("collapsed");

    act(() => panel.result.current.dismiss());
    expect(headerButton.result.current.state).toBe("dismissed");

    act(() => headerButton.result.current.expand());
    expect(panel.result.current.state).toBe("expanded");
  });

  // Some browsers throw on the `localStorage` property itself when storage is
  // blocked, before any method is reached.
  it("works in memory when localStorage cannot even be reached", () => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });

    const slug = freshWorkspace();
    const { result } = renderHook(() => useSkillsGuideState(slug));
    expect(result.current.state).toBe("expanded");

    act(() => result.current.collapse());
    expect(result.current.state).toBe("collapsed");

    act(() => result.current.toggle());
    expect(result.current.state).toBe("expanded");
  });
});
