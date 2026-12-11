// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { LOCALE_REGISTRY } from "../locale-registry";

const { schemas } = JSON.parse(
  readFileSync(resolve(process.cwd(), "../docs/api/openapi.json"), "utf8"),
).components;
const statusSchema = schemas.ExecutionRead.properties.status.$ref.split("/").at(-1);
const statuses: string[] = schemas[statusSchema].enum;

it.each(LOCALE_REGISTRY)("localizes every execution status returned by the API in $code", ({ translation }) => {
  const labels = Object.fromEntries(
    statuses.map((status) => [status, expect.stringMatching(/\S/)]),
  );
  expect(translation).toHaveProperty("agents.executionStatus", labels);
});
