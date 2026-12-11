// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, type Browser } from "@playwright/test";

export async function openDecisionPerson(
  browser: Browser,
  baseURL: string,
  email: string,
  locale: string,
  mobile = false,
) {
  const origin = new URL(baseURL);
  expect(["localhost", "127.0.0.1"]).toContain(origin.hostname);
  const context = await browser.newContext({
    baseURL,
    hasTouch: mobile,
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1280, height: 800 },
  });
  await context.addInitScript(
    (lang) => localStorage.setItem("i18n-lang", lang),
    locale,
  );
  await context.route(origin.origin + "/api/**", (route) =>
    route.continue({
      headers: { ...route.request().headers(), "x-user-email": email },
    }),
  );
  return context.newPage();
}
