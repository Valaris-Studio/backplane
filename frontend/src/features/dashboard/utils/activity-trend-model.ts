// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { isWeekendCalendarDay } from "@/lib/calendar-day";
import type {
  ActivityTrendActorKind,
  ActivityTrendRead,
} from "@/types/dashboard";

export type TrendColorBy = "type" | "person";
export type TrendColorSlot = 1 | 2 | 3 | 4 | 5 | 6 | "other";
export type TrendSeriesKind = "family" | ActivityTrendActorKind;

export interface TrendViewOptions {
  colorBy: TrendColorBy;
  /** Family keys to show; empty means every family. */
  families: readonly string[];
  /** Actor keys to show; empty means everyone. */
  actors: readonly string[];
  /** Fold the daily axis into seven-day blocks that end today. */
  weekly: boolean;
}

export interface TrendSeries {
  key: string;
  kind: TrendSeriesKind;
  /** Null for families (named by the caller), removed agents and the others fold. */
  name: string | null;
  colorSlot: TrendColorSlot;
  /** What the series contributes under the active filters; for a hidden series, what it would. */
  total: number;
  visible: boolean;
  /** The filter keys this series stands for: itself, or every actor it folds. */
  filterKeys: string[];
  /** Only on the others fold: how many actors it holds. */
  memberCount?: number;
}

export interface TrendSegment {
  key: string;
  count: number;
}

export interface TrendBucket {
  start: string;
  end: string;
  total: number;
  /** Visible series only, in stack order, zero counts included. */
  segments: TrendSegment[];
  partial: boolean;
  weekend: boolean;
  beforeWorkspace: boolean;
  quiet: boolean;
}

export interface TrendChange {
  kind: "up" | "down" | "flat" | "large" | "noPrevious";
  /** Always positive; the kind carries the direction. */
  percent: number;
}

export interface TrendFilterOption {
  key: string;
  kind: TrendSeriesKind;
  name: string | null;
  total: number;
  memberCount?: number;
  /** The keys choosing this option selects: its own, or every server fold it merges. */
  filterKeys: string[];
}

export interface TrendView {
  buckets: TrendBucket[];
  series: TrendSeries[];
  total: number;
  change: TrendChange;
  busiest: { start: string; end: string; total: number } | null;
  quietCount: number;
  /** Whole percentages that add up to 100; null when there is nothing to split. */
  split: { people: number; agents: number } | null;
  axis: { max: number; ticks: number[] };
  /** The requested filters with unknown keys dropped; empty means everything. */
  selection: { families: string[]; actors: string[] };
  familyOptions: TrendFilterOption[];
  actorOptions: TrendFilterOption[];
}

const OTHER_FAMILY_KEY = "other";
// The one "N others" entry, whatever the server folds behind it.
const OTHERS_KEY = "others";
const NAMED_ACTOR_SERIES_LIMIT = 5;
const NAMED_COLOR_SLOT_COUNT = 6;
const DAYS_PER_WEEK = 7;
// One event on an axis that tops out at 1 would be a full-height wall.
const MIN_AXIS_MAX = 4;
const MAX_AXIS_INTERVALS = 4;
const ROUND_STEP_LEADING_DIGITS = [1, 2, 5];
// "10x or more" starts at ten times the previous period: +900%.
const TENFOLD = 10;

interface SeriesPlan {
  key: string;
  kind: TrendSeriesKind;
  name: string | null;
  colorSlot: TrendColorSlot;
  /** Indexes into the colouring dimension (families or actors) this series sums. */
  memberIndexes: number[];
  memberCount?: number;
}

function knownSelection(requested: readonly string[], allKeys: string[]) {
  const wanted = new Set(requested);
  const known = allKeys.filter((key) => wanted.has(key));
  return known.length === allKeys.length ? [] : known;
}

function shownFlags(selection: string[], allKeys: string[]) {
  if (selection.length === 0) return allKeys.map(() => true);
  const selected = new Set(selection);
  return allKeys.map((key) => selected.has(key));
}

function namedColorSlot(position: number): TrendColorSlot {
  return Math.min(position + 1, NAMED_COLOR_SLOT_COUNT) as TrendColorSlot;
}

function planFamilySeries(
  familyKeys: string[],
  unfilteredFamilyTotals: number[],
): SeriesPlan[] {
  let namedPosition = 0;
  return familyKeys.flatMap((key, familyIndex): SeriesPlan[] => {
    const isCatchAll = key === OTHER_FAMILY_KEY;
    // The catch-all only exists for event types newer than this client.
    if (isCatchAll && unfilteredFamilyTotals[familyIndex] === 0) return [];
    return [
      {
        key,
        kind: "family",
        name: null,
        colorSlot: isCatchAll ? "other" : namedColorSlot(namedPosition++),
        memberIndexes: [familyIndex],
      },
    ];
  });
}

interface ActorGroups {
  named: number[];
  /** The server's folds, one per kind (or one legacy fold), in server order. */
  serverFolds: number[];
  /** An empty fold only carries previous-period cells: alone, it is no "0 others". */
  serverFoldsActive: boolean;
  serverFoldMembers: number;
}

function groupActors(
  actors: ActivityTrendRead["actors"],
  unfilteredActorTotals: number[],
): ActorGroups {
  const named: number[] = [];
  const serverFolds: number[] = [];
  actors.forEach((actor, actorIndex) =>
    (actor.kind === "others" ? serverFolds : named).push(actorIndex),
  );
  return {
    named,
    serverFolds,
    serverFoldsActive: serverFolds.some(
      (actorIndex) => unfilteredActorTotals[actorIndex]! > 0,
    ),
    serverFoldMembers: serverFolds.reduce(
      (sum, actorIndex) => sum + (actors[actorIndex]!.member_count ?? 1),
      0,
    ),
  };
}

// Slots follow the server's unfiltered ranking, so filtering never repaints
// the actors that remain. Everyone past the leading few, and every server
// fold, shares one "N others" series.
function planActorSeries(
  actors: ActivityTrendRead["actors"],
  groups: ActorGroups,
): SeriesPlan[] {
  const leading = groups.named.slice(0, NAMED_ACTOR_SERIES_LIMIT);
  const clientFolded = groups.named.slice(NAMED_ACTOR_SERIES_LIMIT);

  const plans: SeriesPlan[] = leading.map((actorIndex, position) => ({
    key: actors[actorIndex]!.key,
    kind: actors[actorIndex]!.kind,
    name: actors[actorIndex]!.name,
    colorSlot: namedColorSlot(position),
    memberIndexes: [actorIndex],
  }));

  if (clientFolded.length > 0 || groups.serverFoldsActive) {
    // Empty server folds stay out, as they stay out of the people menu: the
    // legend's hide and show work on the keys that menu offers.
    const foldsShown = groups.serverFoldsActive;
    plans.push({
      key: OTHERS_KEY,
      kind: "others",
      name: null,
      colorSlot: "other",
      memberIndexes: [...clientFolded, ...(foldsShown ? groups.serverFolds : [])],
      memberCount: clientFolded.length + (foldsShown ? groups.serverFoldMembers : 0),
    });
  }
  return plans;
}

function changeBetween(current: number, previous: number): TrendChange {
  if (previous === 0) return { kind: "noPrevious", percent: 0 };
  const percent = Math.round(((current - previous) / previous) * 100);
  // On the raw counts: a rounded +899.6% must not read as "10x or more".
  if (current >= previous * TENFOLD) return { kind: "large", percent };
  if (percent === 0) return { kind: "flat", percent: 0 };
  return { kind: percent > 0 ? "up" : "down", percent: Math.abs(percent) };
}

function roundAxis(peak: number) {
  const top = Math.max(peak, MIN_AXIS_MAX);
  for (let magnitude = 1; ; magnitude *= 10) {
    for (const leadingDigit of ROUND_STEP_LEADING_DIGITS) {
      const step = leadingDigit * magnitude;
      const intervals = Math.ceil(top / step);
      if (intervals <= MAX_AXIS_INTERVALS) {
        return {
          max: intervals * step,
          ticks: Array.from({ length: intervals + 1 }, (_, tick) => tick * step),
        };
      }
    }
  }
}

function minDay(a: string, b: string | undefined) {
  return b !== undefined && b < a ? b : a;
}

export function buildTrendView(
  response: ActivityTrendRead,
  options: TrendViewOptions,
): TrendView {
  const { days, actors } = response;
  const familyKeys = response.families.map((family) => family.key);
  const actorKeys = actors.map((actor) => actor.key);
  const selectedFamilies = knownSelection(options.families, familyKeys);
  const selectedActors = knownSelection(options.actors, actorKeys);
  const familyShown = shownFlags(selectedFamilies, familyKeys);
  const actorShown = shownFlags(selectedActors, actorKeys);

  const byType = options.colorBy === "type";
  const unfilteredFamilyTotals = familyKeys.map(() => 0);
  const unfilteredActorTotals = actorKeys.map(() => 0);
  for (const [, familyIndex, actorIndex, count] of response.cells) {
    unfilteredFamilyTotals[familyIndex]! += count;
    unfilteredActorTotals[actorIndex]! += count;
  }
  const actorGroups = groupActors(actors, unfilteredActorTotals);
  // A fold counts as what it holds. A legacy fold does not say: it held
  // everyone past the old cap, agents included, so it falls back to people.
  const actorIsAgent = actors.map(
    (actor) =>
      actor.kind === "agent" ||
      (actor.kind === "others" && actor.folded_kind === "agent"),
  );
  const plans = byType
    ? planFamilySeries(familyKeys, unfilteredFamilyTotals)
    : planActorSeries(actors, actorGroups);
  const coloredShown = byType ? familyShown : actorShown;
  const seriesVisible = plans.map((plan) =>
    plan.memberIndexes.some((member) => coloredShown[member]),
  );
  const seriesOfMember = new Map<number, number>();
  plans.forEach((plan, seriesIndex) =>
    plan.memberIndexes.forEach((member) =>
      seriesOfMember.set(member, seriesIndex),
    ),
  );

  // Weekly blocks are anchored on today, so a short remainder lands in the
  // oldest block rather than making the current week ragged.
  const blockSize = options.weekly ? DAYS_PER_WEEK : 1;
  const bucketCount = Math.ceil(days.length / blockSize);
  const leadingGap = bucketCount * blockSize - days.length;
  const bucketOfDay = (dayIndex: number) =>
    Math.floor((dayIndex + leadingGap) / blockSize);

  const bucketSeriesCounts = Array.from({ length: bucketCount }, () =>
    plans.map(() => 0),
  );
  const bucketTotals = Array.from({ length: bucketCount }, () => 0);
  const seriesTotals = plans.map(() => 0);
  const familyOptionTotals = familyKeys.map(() => 0);
  const actorOptionTotals = actorKeys.map(() => 0);
  let total = 0;
  let agentTotal = 0;
  let firstActiveDayIndex = days.length;

  for (const [dayIndex, familyIndex, actorIndex, count] of response.cells) {
    firstActiveDayIndex = Math.min(firstActiveDayIndex, dayIndex);
    const familyOn = familyShown[familyIndex]!;
    const actorOn = actorShown[actorIndex]!;
    if (actorOn) familyOptionTotals[familyIndex]! += count;
    if (familyOn) actorOptionTotals[actorIndex]! += count;

    const seriesIndex = seriesOfMember.get(byType ? familyIndex : actorIndex);
    const coloredOn = byType ? familyOn : actorOn;
    const crossOn = byType ? actorOn : familyOn;
    if (
      seriesIndex !== undefined &&
      crossOn &&
      (coloredOn || !seriesVisible[seriesIndex])
    ) {
      seriesTotals[seriesIndex]! += count;
    }
    if (!familyOn || !actorOn) continue;

    const bucketIndex = bucketOfDay(dayIndex);
    bucketTotals[bucketIndex]! += count;
    if (seriesIndex !== undefined) {
      bucketSeriesCounts[bucketIndex]![seriesIndex]! += count;
    }
    total += count;
    if (actorIsAgent[actorIndex]) agentTotal += count;
  }

  let previousTotal = 0;
  for (const [familyIndex, actorIndex, count] of response.previous.cells) {
    if (familyShown[familyIndex] && actorShown[actorIndex]) {
      previousTotal += count;
    }
  }

  // Recorded activity proves the workspace existed, whatever its creation
  // date says (imported or backdated history).
  const existsFrom = minDay(
    response.workspace_created_on,
    days[firstActiveDayIndex],
  );

  const buckets: TrendBucket[] = bucketTotals.map((bucketTotal, bucketIndex) => {
    const start = days[Math.max(0, bucketIndex * blockSize - leadingGap)]!;
    const end = days[(bucketIndex + 1) * blockSize - leadingGap - 1]!;
    const beforeWorkspace = end < existsFrom;
    const partial = bucketIndex === bucketCount - 1;
    return {
      start,
      end,
      total: bucketTotal,
      segments: plans.flatMap((plan, seriesIndex) =>
        seriesVisible[seriesIndex]
          ? [
              {
                key: plan.key,
                count: bucketSeriesCounts[bucketIndex]![seriesIndex]!,
              },
            ]
          : [],
      ),
      partial,
      weekend: !options.weekly && isWeekendCalendarDay(start),
      beforeWorkspace,
      // Today (or this week) is not over, so it cannot be quiet yet.
      quiet: !beforeWorkspace && !partial && bucketTotal === 0,
    };
  });

  const peak = Math.max(0, ...bucketTotals);
  const busiestBucket =
    peak > 0 ? buckets.find((bucket) => bucket.total === peak)! : null;
  const peopleShare = total > 0 ? Math.round(((total - agentTotal) / total) * 100) : 0;

  const mergedFoldsOption: TrendFilterOption[] = actorGroups.serverFoldsActive
    ? [
        {
          key: OTHERS_KEY,
          kind: "others",
          name: null,
          total: actorGroups.serverFolds.reduce(
            (sum, actorIndex) => sum + actorOptionTotals[actorIndex]!,
            0,
          ),
          memberCount: actorGroups.serverFoldMembers,
          filterKeys: actorGroups.serverFolds.map((actorIndex) => actorKeys[actorIndex]!),
        },
      ]
    : [];

  return {
    buckets,
    series: plans.map((plan, seriesIndex) => ({
      key: plan.key,
      kind: plan.kind,
      name: plan.name,
      colorSlot: plan.colorSlot,
      total: seriesTotals[seriesIndex]!,
      visible: seriesVisible[seriesIndex]!,
      filterKeys: plan.memberIndexes.map(
        (member) => (byType ? familyKeys : actorKeys)[member]!,
      ),
      ...(plan.memberCount !== undefined
        ? { memberCount: plan.memberCount }
        : {}),
    })),
    total,
    change: changeBetween(total, previousTotal),
    busiest: busiestBucket && {
      start: busiestBucket.start,
      end: busiestBucket.end,
      total: busiestBucket.total,
    },
    quietCount: buckets.filter((bucket) => bucket.quiet).length,
    split:
      total > 0 ? { people: peopleShare, agents: 100 - peopleShare } : null,
    axis: roundAxis(peak),
    selection: { families: selectedFamilies, actors: selectedActors },
    familyOptions: familyKeys.flatMap((key, familyIndex) =>
      key === OTHER_FAMILY_KEY && unfilteredFamilyTotals[familyIndex] === 0
        ? []
        : [
            {
              key,
              kind: "family" as const,
              name: null,
              total: familyOptionTotals[familyIndex]!,
              filterKeys: [key],
            },
          ],
    ),
    actorOptions: [
      ...actorGroups.named.map((actorIndex) => {
        const actor = actors[actorIndex]!;
        return {
          key: actor.key,
          kind: actor.kind,
          name: actor.name,
          total: actorOptionTotals[actorIndex]!,
          filterKeys: [actor.key],
        };
      }),
      ...mergedFoldsOption,
    ],
  };
}

function asKeys(target: string | readonly string[]) {
  return typeof target === "string" ? [target] : [...target];
}

/** Show only `target`; choosing what is already isolated restores everything (`[]`). */
export function isolateSelection(
  current: readonly string[],
  target: string | readonly string[],
): string[] {
  const keys = asKeys(target);
  const alreadyIsolated =
    current.length === keys.length && keys.every((key) => current.includes(key));
  return alreadyIsolated ? [] : keys;
}

/**
 * Hide or show `target` without touching the rest. An empty `current` means
 * everything is showing; a result that shows everything or nothing collapses
 * back to that empty state.
 */
export function toggleSelection(
  current: readonly string[],
  target: string | readonly string[],
  allKeys: readonly string[],
): string[] {
  const shown = new Set(current.length === 0 ? allKeys : current);
  const keys = asKeys(target);
  const hiding = keys.every((key) => shown.has(key));
  for (const key of keys) {
    if (hiding) shown.delete(key);
    else shown.add(key);
  }
  const next = allKeys.filter((key) => shown.has(key));
  return next.length === 0 || next.length === allKeys.length ? [] : next;
}

/**
 * A multi-select menu choice: checking a key narrows the view to the checked
 * keys, unchecking the last one (or checking them all) restores everything.
 * An option standing for several keys checks or unchecks them together.
 */
export function chooseSelection(
  current: readonly string[],
  target: string | readonly string[],
  allKeys: readonly string[],
): string[] {
  const keys = asKeys(target);
  const chosen = new Set(current);
  const unchecking = keys.every((key) => chosen.has(key));
  for (const key of keys) {
    if (unchecking) chosen.delete(key);
    else chosen.add(key);
  }
  const next = allKeys.filter((candidate) => chosen.has(candidate));
  return next.length === allKeys.length ? [] : next;
}

export function isOptionChosen(
  option: TrendFilterOption,
  selected: readonly string[],
) {
  return option.filterKeys.every((key) => selected.includes(key));
}
