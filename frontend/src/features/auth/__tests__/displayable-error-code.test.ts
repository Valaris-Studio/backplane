// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { isDisplayableErrorCode } from "../displayable-error-code";

describe("isDisplayableErrorCode", () => {
  it.each(["email_domain_not_allowed", "invalid_client", "ERR-4471", "a", "a".repeat(64)])(
    "shows %s, a code Backplane can send",
    (code) => {
      expect(isDisplayableErrorCode(code)).toBe(true);
    },
  );

  it.each([
    ["no parameter", null],
    ["an empty value", ""],
    ["65 characters", "a".repeat(65)],
    ["a space", "account locked"],
    ["a sentence", "Your account is locked. Call 555-0100."],
    ["punctuation", "locked!"],
    ["a non-ASCII letter", "código"],
    ["markup", "<b>x</b>"],
  ])("refuses %s", (_label, value) => {
    expect(isDisplayableErrorCode(value)).toBe(false);
  });
});
