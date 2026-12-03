// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import {
  AGENTS_FOLD_KEY,
  FAMILY_KEYS,
  LAST_DAY,
  PEOPLE_FOLD_KEY,
  buildTrendResponse,
  isoDaysEnding,
  type DatedCell,
  type PreviousCell,
  type ServerFold,
} from "../../__tests__/activity-trend-fixtures";
import {
  buildTrendView,
  isolateSelection,
  toggleSelection,
  type TrendColorBy,
  type TrendView,
} from "../activity-trend-model";
import type { ActivityTrendRead } from "@/types/dashboard";

// Every legend chip, in every response the server can send, must hide and come
// back, and isolate and come back. Responses are generated from a fixed seed,
// so a failure names the response that broke and replays exactly.

const SEED = 20_261_130;
const RESPONSE_COUNT = 300;
const COLOR_MODES: TrendColorBy[] = ["type", "person"];

type Random = () => number;

// mulberry32: small, fast and the same on every machine.
function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function generatedResponse(random: Random): ActivityTrendRead {
  const between = (min: number, max: number) =>
    min + Math.floor(random() * (max - min + 1));
  const chance = (probability: number) => random() < probability;
  const pick = <T,>(list: readonly T[]) => list[between(0, list.length - 1)]!;

  const days = pick([7, 30, 91]);
  const dayAxis = isoDaysEnding(LAST_DAY, days);
  // `other` only holds event types newer than the client, so it is rare.
  const families = FAMILY_KEYS.filter((key) => key !== "other" || chance(0.2));
  const activity = (count: number) =>
    Array.from({ length: count }, () => ({
      day: pick(dayAxis),
      family: pick(families),
      count: between(1, 40),
    }));

  const unranked = Array.from({ length: between(0, 12) }, (_, index) => {
    const agent = chance(0.35);
    return {
      key: agent ? `agent:a${index}` : `user:u${index}`,
      kind: agent ? ("agent" as const) : ("user" as const),
      // A removed agent has no name left.
      name: agent && chance(0.15) ? null : `Actor ${index}`,
      cells: activity(between(1, 4)),
    };
  });
  const totalOf = (cells: { count: number }[]) =>
    cells.reduce((sum, cell) => sum + cell.count, 0);
  // The server ranks named actors busiest first.
  const ranked = [...unranked].sort((a, b) => totalOf(b.cells) - totalOf(a.cells));

  // A fold holds actors past the server's cap, or is empty and only there for
  // someone active in the previous period alone.
  const legacy = chance(0.15);
  const folds: ServerFold[] = [];
  const previousOnly: string[] = [];
  for (const [key, foldedKind] of [
    [PEOPLE_FOLD_KEY, "user"],
    [AGENTS_FOLD_KEY, "agent"],
  ] as const) {
    if (legacy && foldedKind === "agent") continue;
    if (!chance(0.45)) continue;
    const empty = chance(0.5);
    folds.push({
      key: legacy ? "others" : key,
      foldedKind,
      memberCount: empty ? 0 : between(1, 6),
      cells: empty ? [] : activity(between(1, 3)),
    });
    if (empty) previousOnly.push(legacy ? "others" : key);
  }

  const actorKeys = [...ranked.map((actor) => actor.key), ...folds.map((fold) => fold.key)];
  const previous: PreviousCell[] = [
    ...previousOnly.map((actor) => ({ family: pick(families), actor, count: between(1, 20) })),
    ...(actorKeys.length === 0
      ? []
      : Array.from({ length: between(0, 6) }, () => ({
          family: pick(families),
          actor: pick(actorKeys),
          count: between(1, 30),
        }))),
  ];

  const legacyFold = legacy ? folds[0] : undefined;
  return buildTrendResponse({
    days,
    workspaceCreatedOn: dayAxis[between(0, dayAxis.length - 1)]!,
    actors: ranked.map(({ key, kind, name }) => ({ key, kind, name })),
    ...(legacyFold
      ? { serverOthers: { memberCount: legacyFold.memberCount, cells: legacyFold.cells } }
      : { serverFolds: folds }),
    cells: ranked.flatMap((actor) =>
      actor.cells.map((cell): DatedCell => ({ ...cell, actor: actor.key })),
    ),
    previous,
  });
}

function viewWith(response: ActivityTrendRead, colorBy: TrendColorBy, selected: string[]) {
  return buildTrendView(response, {
    colorBy,
    families: colorBy === "type" ? selected : [],
    actors: colorBy === "person" ? selected : [],
    weekly: false,
  });
}

// What the panel hands the legend: the coloured dimension's selection and
// every key its menu offers.
function selectionOf(view: TrendView, colorBy: TrendColorBy) {
  return colorBy === "type" ? view.selection.families : view.selection.actors;
}

function menuKeysOf(view: TrendView, colorBy: TrendColorBy) {
  return (colorBy === "type" ? view.familyOptions : view.actorOptions).flatMap(
    (option) => option.filterKeys,
  );
}

function seriesNamed(view: TrendView, key: string) {
  return view.series.find((series) => series.key === key)!;
}

function visibility(view: TrendView) {
  return Object.fromEntries(view.series.map((series) => [series.key, series.visible]));
}

function roundTripFailures(response: ActivityTrendRead, colorBy: TrendColorBy) {
  const failures: string[] = [];
  const everything = viewWith(response, colorBy, []);
  const alone = everything.series.length === 1;

  for (const series of everything.series) {
    const fail = (what: string) => failures.push(`${colorBy} / ${series.key}: ${what}`);
    const everyOtherSeries = (shown: boolean) =>
      Object.fromEntries(
        everything.series.map((entry) => [
          entry.key,
          entry.key === series.key ? !shown : shown,
        ]),
      );

    const hiddenKeys = toggleSelection(
      selectionOf(everything, colorBy),
      series.filterKeys,
      menuKeysOf(everything, colorBy),
    );
    const hidden = viewWith(response, colorBy, hiddenKeys);
    if (alone) {
      // Hiding the only series would leave nothing, so everything stays.
      if (hiddenKeys.length > 0) fail("hiding the only series filtered something");
    } else {
      if (!sameJson(visibility(hidden), everyOtherSeries(true))) {
        fail(`hide left ${JSON.stringify(visibility(hidden))}`);
      }
      if (hidden.total !== everything.total - series.total) {
        fail(`hide totals ${hidden.total}, expected ${everything.total - series.total}`);
      }
    }
    const shownAgain = toggleSelection(
      selectionOf(hidden, colorBy),
      seriesNamed(hidden, series.key).filterKeys,
      menuKeysOf(hidden, colorBy),
    );
    if (shownAgain.length > 0) fail(`show after hide kept ${JSON.stringify(shownAgain)}`);

    const isolatedKeys = isolateSelection(selectionOf(everything, colorBy), series.filterKeys);
    const isolated = viewWith(response, colorBy, isolatedKeys);
    if (!alone) {
      if (!sameJson(visibility(isolated), everyOtherSeries(false))) {
        fail(`isolate left ${JSON.stringify(visibility(isolated))}`);
      }
      if (isolated.total !== series.total) {
        fail(`isolate totals ${isolated.total}, expected ${series.total}`);
      }
    }
    const allAgain = isolateSelection(
      selectionOf(isolated, colorBy),
      seriesNamed(isolated, series.key).filterKeys,
    );
    if (
      allAgain.length > 0 &&
      !sameJson(visibility(viewWith(response, colorBy, allAgain)), visibility(everything))
    ) {
      fail(`show all after isolate kept ${JSON.stringify(allAgain)}`);
    }
  }
  return failures;
}

function sameJson(actual: unknown, expected: unknown) {
  return JSON.stringify(actual) === JSON.stringify(expected);
}

describe("legend round trips over generated responses", () => {
  const random = seededRandom(SEED);
  const responses = Array.from({ length: RESPONSE_COUNT }, () => generatedResponse(random));

  it("generates the cases that matter: client folds beside an empty server fold", () => {
    // Guard: without these the round trips below would prove little.
    const clientFoldsBesideEmptyFold = responses.filter((response) => {
      const named = response.actors.filter((actor) => actor.kind !== "others");
      const folds = response.actors.filter((actor) => actor.kind === "others");
      return named.length > 5 && folds.length > 0 && folds.every((fold) => fold.total === 0);
    });
    expect(clientFoldsBesideEmptyFold.length).toBeGreaterThanOrEqual(10);
  });

  it.each(COLOR_MODES)(
    "hides then shows, and isolates then shows all, every series coloured by %s",
    (colorBy) => {
      const failures = responses.flatMap((response, index) =>
        roundTripFailures(response, colorBy).map((failure) => `response ${index}: ${failure}`),
      );

      expect(failures.slice(0, 5), `${failures.length} failures`).toEqual([]);
    },
  );
});
