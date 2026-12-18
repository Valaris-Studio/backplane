// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router-dom";
import { useScrollToLocationHash } from "../use-scroll-to-location-hash";

// jsdom has neither layout nor ResizeObserver: the test drives both by hand.
let layoutChanged: () => void = () => {};
class ResizeObserverStub {
  constructor(callback: () => void) {
    layoutChanged = callback;
  }
  observe() {}
  disconnect() {}
}

const scrolledTo: string[] = [];

function Settings({ webhooksArrive }: { webhooksArrive?: boolean }) {
  useScrollToLocationHash();
  const [showWebhooks, setShowWebhooks] = useState(false);
  return (
    <main>
      <Link to={{ hash: "#danger-zone" }}>1 thing to look at</Link>
      <input aria-label="Search" />
      {webhooksArrive ? (
        <button type="button" onClick={() => setShowWebhooks(true)}>
          membership loaded
        </button>
      ) : null}
      <div>
        <section id="integrations" tabIndex={-1}>
          Git connections
        </section>
        {showWebhooks ? (
          <section id="webhooks" tabIndex={-1}>
            Webhooks
          </section>
        ) : null}
        <section id="danger-zone" tabIndex={-1}>
          Danger zone
        </section>
      </div>
    </main>
  );
}

function openAt(entry: string, props: { webhooksArrive?: boolean } = {}) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Settings {...props} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  scrolledTo.length = 0;
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolledTo.push(this.id);
  };
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useScrollToLocationHash", () => {
  it("opens a deep link from the panel's clause on its section, with keyboard navigation starting there", () => {
    openAt("/acme/settings#integrations");

    expect(scrolledTo).toEqual(["integrations"]);
    expect(document.activeElement?.id).toBe("integrations");
  });

  it("lands the OAuth return on the Git connections section", () => {
    openAt("/acme/settings?oauth_error=github_denied#integrations");

    expect(scrolledTo).toEqual(["integrations"]);
  });

  it("jumps once when a clause on the page is followed", () => {
    openAt("/acme/settings");

    fireEvent.click(screen.getByRole("link", { name: "1 thing to look at" }));

    expect(scrolledTo).toEqual(["danger-zone"]);
    expect(document.activeElement?.id).toBe("danger-zone");
  });

  it("ignores a fragment it cannot decode and keeps the page", () => {
    expect(() => openAt("/acme/settings#%")).not.toThrow();
    expect(() => openAt("/acme/settings#%E0%A4%A")).not.toThrow();

    expect(scrolledTo).toEqual([]);
    expect(screen.getAllByText("Danger zone").length).toBeGreaterThan(0);
  });

  // The arrival is seen by a MutationObserver, whose callback runs as a microtask: the async act flushes it.
  it("waits for a section that arrives late, then jumps to it once", async () => {
    openAt("/acme/settings#webhooks", { webhooksArrive: true });
    expect(scrolledTo).toEqual([]);

    await act(async () => {
      screen.getByRole("button", { name: "membership loaded" }).click();
    });

    expect(scrolledTo).toEqual(["webhooks"]);
    expect(document.activeElement?.id).toBe("webhooks");
  });

  it("never jumps twice in one navigation, even when other sections arrive", async () => {
    openAt("/acme/settings#danger-zone", { webhooksArrive: true });

    await act(async () => {
      screen.getByRole("button", { name: "membership loaded" }).click();
    });

    expect(scrolledTo).toEqual(["danger-zone"]);
  });

  it("keeps the section in view while what precedes it settles, without taking focus again", () => {
    openAt("/acme/settings#danger-zone");
    const search = screen.getByRole("textbox", { name: "Search" });
    search.focus();

    act(() => layoutChanged());

    expect(scrolledTo).toEqual(["danger-zone", "danger-zone"]);
    expect(document.activeElement).toBe(search);
  });

  it("stops following once the person scrolls on their own", () => {
    openAt("/acme/settings#danger-zone");

    act(() => {
      window.dispatchEvent(new Event("wheel"));
      layoutChanged();
    });

    expect(scrolledTo).toEqual(["danger-zone"]);
  });

  it("stops following once the page has had time to settle", () => {
    openAt("/acme/settings#danger-zone");

    act(() => {
      vi.advanceTimersByTime(6000);
      layoutChanged();
    });

    expect(scrolledTo).toEqual(["danger-zone"]);
  });

  it("does not take focus from where the person already is when a late section arrives", async () => {
    openAt("/acme/settings#webhooks", { webhooksArrive: true });
    const search = screen.getByRole("textbox", { name: "Search" });
    search.focus();

    await act(async () => {
      screen.getByRole("button", { name: "membership loaded" }).click();
    });

    expect(scrolledTo).toEqual(["webhooks"]);
    expect(document.activeElement).toBe(search);
  });

  it("does nothing without a fragment", () => {
    openAt("/acme/settings");

    expect(scrolledTo).toEqual([]);
  });
});
