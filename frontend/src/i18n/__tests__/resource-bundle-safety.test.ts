// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createInstance } from "i18next";
import { expect, it } from "vitest";

it("merges catalog keys without modifying inherited built-in functions", async () => {
  const i18n = createInstance();
  await i18n.init({
    lng: "en",
    resources: { en: { translation: { common: { save: "Save" } } } },
  });
  const builtin = Object.prototype.toString;
  const originalCall = Object.getOwnPropertyDescriptor(builtin, "call");
  let callAfterMerge: PropertyDescriptor | undefined;

  try {
    // Match the deep, overwriting merge used by the lazy catalog loader.
    i18n.addResourceBundle(
      "en",
      "translation",
      { toString: { call: "catalog text" }, common: { save: "Updated" } },
      true,
      true,
    );
    callAfterMerge = Object.getOwnPropertyDescriptor(builtin, "call");
  } finally {
    // A vulnerable dependency must not contaminate the test process.
    if (originalCall) Object.defineProperty(builtin, "call", originalCall);
    else Reflect.deleteProperty(builtin, "call");
  }

  expect(callAfterMerge).toEqual(originalCall);
  expect(i18n.t("common.save")).toBe("Updated");
});
