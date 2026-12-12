// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from "vitest";
import i18n from "@/i18n/config";
import { SUPPORTED_LANGUAGES } from "@/i18n/supported-languages";
import { notificationCopy } from "../category-copy";
import { linkToRoute, notificationRoute } from "../link-to-route";
import { CATEGORY_ORDER, RESERVED_CATEGORIES } from "../prefs-taxonomy";
import type { NotificationRead } from "../../api/notifications-api";

// mcp_update_available tells a person that the MCP server behind one of their
// keys is behind this instance's recommended version. It opens their API keys,
// where the row offers the prompt that updates it.

function makeNotification(overrides: Partial<NotificationRead> = {}): NotificationRead {
  return {
    id: "n1",
    recipient_user_id: "u1",
    workspace_id: "w1",
    board_id: null,
    category: "mcp_update_available",
    actor_id: null,
    is_agent_actor: false,
    entity_type: "api_key",
    entity_id: "key-1",
    params: { key_name: "Laptop", running_version: "0.10.5", recommended_version: "0.10.6" },
    link: { kind: "settings_api_keys", workspace_slug: "acme" },
    read_at: null,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("the API keys link", () => {
  it("opens the API keys of the link's workspace", () => {
    expect(linkToRoute({ kind: "settings_api_keys", workspace_slug: "acme" })).toBe(
      "/acme?account=api-keys",
    );
  });

  it("falls back to the inbox's workspace", () => {
    expect(linkToRoute({ kind: "settings_api_keys" }, "acme")).toBe("/acme?account=api-keys");
  });

  it("keeps a persisted slug inside one path segment", () => {
    const route = linkToRoute({ kind: "settings_api_keys", workspace_slug: "/evil.invalid" });
    const target = new URL(route!, "https://backplane.invalid");
    expect(target.origin).toBe("https://backplane.invalid");
    expect(target.search).toBe("?account=api-keys");
  });
});

describe("notificationRoute", () => {
  it("opens the API keys for an MCP update whatever the link says", () => {
    expect(
      notificationRoute({
        category: "mcp_update_available",
        link: { kind: "workspace", workspace_slug: "acme" },
      }),
    ).toBe("/acme?account=api-keys");
    expect(notificationRoute({ category: "mcp_update_available", link: null }, "acme")).toBe(
      "/acme?account=api-keys",
    );
  });

  it("resolves every other category through its link", () => {
    expect(
      notificationRoute({
        category: "card_created",
        link: { kind: "board", board_id: "b1", workspace_slug: "acme" },
      }),
    ).toBe("/acme/boards/b1");
    expect(notificationRoute({ category: "card_created", link: null }, "acme")).toBeNull();
  });

  it("has nowhere to go without any workspace", () => {
    expect(notificationRoute({ category: "mcp_update_available", link: null })).toBeNull();
  });
});

describe("MCP update copy", () => {
  // The inbox shows about 22 characters of title and 60 of body on one line,
  // so the recommendation leads and the key name is quoted.
  it("leads with the recommendation and quotes the key name", () => {
    const copy = notificationCopy(makeNotification(), i18n.t.bind(i18n));
    expect(copy.title).toBe("MCP server update");
    expect(copy.body).toBe("Backplane recommends 0.10.6. The key 'Laptop' uses 0.10.5.");
  });

  it.each([
    ["es", "Actualiza el MCP", "Backplane recomienda la 0.10.6. La clave 'Laptop' usa la 0.10.5."],
    ["pt-BR", "Atualize o MCP", "O Backplane recomenda a 0.10.6. A chave 'Laptop' usa a 0.10.5."],
  ])("reads the same way in %s", async (locale, title, body) => {
    await i18n.changeLanguage(locale);
    const copy = notificationCopy(makeNotification(), i18n.t.bind(i18n));
    expect(copy.title).toBe(title);
    expect(copy.body).toBe(body);
  });

  it.each(SUPPORTED_LANGUAGES)("keeps the title within 22 characters in %s", async (locale) => {
    await i18n.changeLanguage(locale);
    expect(notificationCopy(makeNotification(), i18n.t.bind(i18n)).title.length).toBeLessThanOrEqual(22);
  });

  it("says older than 0.10.5 when the server could not report its version", () => {
    const copy = notificationCopy(
      makeNotification({
        params: { key_name: "Laptop", running_version: null, recommended_version: "0.10.6" },
      }),
      i18n.t.bind(i18n),
    );
    expect(copy.body).toBe(
      "Backplane recommends 0.10.6. The key 'Laptop' uses a server older than 0.10.5.",
    );
  });

  it.each(SUPPORTED_LANGUAGES)("renders both bodies without placeholders in %s", async (locale) => {
    await i18n.changeLanguage(locale);
    for (const running_version of ["0.10.5", null]) {
      const copy = notificationCopy(
        makeNotification({
          params: { key_name: "Laptop", running_version, recommended_version: "0.10.6" },
        }),
        i18n.t.bind(i18n),
      );
      expect(copy.title).not.toMatch(/mcp update available|\{\{/i);
      expect(copy.body).toContain("Laptop");
      expect(copy.body).toContain("0.10.6");
      expect(copy.body).not.toMatch(/\{\{|null/);
      expect(copy.body).toContain(running_version ?? "0.10.5");
    }
  });
});

describe("MCP update preferences", () => {
  it("is a live category in the preferences grid", () => {
    expect(CATEGORY_ORDER).toContain("mcp_update_available");
    expect(RESERVED_CATEGORIES.has("mcp_update_available")).toBe(false);
  });

  it.each(SUPPORTED_LANGUAGES)("has a preferences label in %s", async (locale) => {
    await i18n.changeLanguage(locale);
    const key = "notifications.prefs.category.mcp_update_available";
    expect(i18n.exists(key)).toBe(true);
    expect(i18n.t(key)).not.toBe(key);
  });
});
