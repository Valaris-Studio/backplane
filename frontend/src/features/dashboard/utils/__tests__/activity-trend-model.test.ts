// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import {
  AGENTS_FOLD_KEY,
  ATLAS,
  CARLA,
  FAMILY_KEYS,
  LAST_DAY,
  PEOPLE_FOLD_KEY,
  TOMAS,
  buildTrendResponse,
  isoDaysEnding,
  weekResponse,
  type DatedCell,
} from "../../__tests__/activity-trend-fixtures";
import {
  buildTrendView,
  chooseSelection,
  isolateSelection,
  toggleSelection,
} from "../activity-trend-model";

const EVERYTHING = { families: [], actors: [], weekly: false } as const;
const BY_TYPE = { ...EVERYTHING, colorBy: "type" } as const;
const BY_PERSON = { ...EVERYTHING, colorBy: "person" } as const;

function countsOf(bucket: { segments: { key: string; count: number }[] }) {
  return Object.fromEntries(
    bucket.segments.map((segment) => [segment.key, segment.count]),
  );
}

/** One actor, one family, one active day: the smallest response with a total. */
function singleDayResponse(count: number, previousCount = 0) {
  return buildTrendResponse({
    days: 7,
    workspaceCreatedOn: "2026-01-01",
    actors: [CARLA],
    cells:
      count > 0
        ? [{ day: LAST_DAY, family: "cards", actor: CARLA.key, count }]
        : [],
    previous:
      previousCount > 0
        ? [{ family: "cards", actor: CARLA.key, count: previousCount }]
        : [],
  });
}

describe("buildTrendView: daily buckets", () => {
  it("returns one bucket per day of the response axis, oldest first", () => {
    const view = buildTrendView(weekResponse(), BY_TYPE);

    expect(view.buckets.map((bucket) => bucket.start)).toEqual(
      isoDaysEnding(LAST_DAY, 7),
    );
    for (const bucket of view.buckets) expect(bucket.end).toBe(bucket.start);
  });

  it("totals every day from the sparse cells and keeps days without cells at zero", () => {
    const view = buildTrendView(weekResponse(), BY_TYPE);

    expect(view.buckets.map((bucket) => bucket.total)).toEqual([
      0, 10, 0, 5, 4, 0, 12,
    ]);
    expect(view.total).toBe(31);
  });

  it("stacks segments in the family order of the response, zero families included", () => {
    const view = buildTrendView(weekResponse(), BY_TYPE);
    const tuesday = view.buckets[1]!;

    // `other` has no events anywhere in the range, so it is not a series.
    expect(tuesday.segments.map((segment) => segment.key)).toEqual([
      "cards",
      "moves",
      "notes",
      "runs",
      "setup",
      "people",
    ]);
    expect(countsOf(tuesday)).toEqual({
      cards: 3,
      moves: 2,
      notes: 0,
      runs: 5,
      setup: 0,
      people: 0,
    });
  });

  it("makes each bucket total the sum of its segments", () => {
    const view = buildTrendView(weekResponse(), BY_TYPE);

    for (const bucket of view.buckets) {
      const stacked = bucket.segments.reduce(
        (sum, segment) => sum + segment.count,
        0,
      );
      expect(stacked).toBe(bucket.total);
    }
  });

  it("marks only the last bucket, today, as partial", () => {
    const view = buildTrendView(weekResponse(), BY_TYPE);

    expect(view.buckets.map((bucket) => bucket.partial)).toEqual([
      false, false, false, false, false, false, true,
    ]);
  });

  it("flags Saturday and Sunday as weekend without consulting the machine's zone", () => {
    const view = buildTrendView(weekResponse(), BY_TYPE);

    // Mon 23 .. Sun 29 Nov 2026.
    expect(view.buckets.map((bucket) => bucket.weekend)).toEqual([
      false, false, false, false, false, true, true,
    ]);
  });

  it("tells a quiet day from a day before the workspace existed", () => {
    const view = buildTrendView(weekResponse(), BY_TYPE);

    // Workspace created Tue 24: Monday did not exist, Wed and Sat were quiet.
    expect(view.buckets.map((bucket) => bucket.beforeWorkspace)).toEqual([
      true, false, false, false, false, false, false,
    ]);
    expect(view.buckets.map((bucket) => bucket.quiet)).toEqual([
      false, false, true, false, false, true, false,
    ]);
    expect(view.quietCount).toBe(2);
  });

  it("never counts today as a quiet day: it is not over", () => {
    const response = buildTrendResponse({
      days: 7,
      workspaceCreatedOn: "2026-01-01",
      actors: [CARLA],
      cells: [{ day: "2026-11-27", family: "cards", actor: CARLA.key, count: 3 }],
    });

    const view = buildTrendView(response, BY_TYPE);

    expect(view.buckets.at(-1)).toMatchObject({
      start: LAST_DAY,
      partial: true,
      total: 0,
      quiet: false,
    });
    // Mon 23 to Sat 28 are over; Fri 27 had events.
    expect(view.quietCount).toBe(5);
  });

  it("has no quiet days on the workspace's first day", () => {
    const response = buildTrendResponse({
      days: 7,
      workspaceCreatedOn: LAST_DAY,
      actors: [],
      cells: [],
    });

    const view = buildTrendView(response, BY_TYPE);

    expect(view.buckets.map((bucket) => bucket.quiet)).toEqual([
      false, false, false, false, false, false, false,
    ]);
    expect(view.quietCount).toBe(0);
  });

  it("keeps today out of the quiet count under a filter that empties it", () => {
    // Today has only moves and runs; with notes isolated it is empty, still
    // not over, so still not quiet.
    const view = buildTrendView(weekResponse(), {
      ...BY_TYPE,
      families: ["notes"],
    });

    expect(view.buckets.at(-1)!.quiet).toBe(false);
    // Tue 24, Wed 25, Fri 27 and Sat 28; Thu 26 had the note.
    expect(view.quietCount).toBe(4);
  });
});

describe("buildTrendView: colour by type", () => {
  it("lists the six families in stack order with their palette slot and range total", () => {
    const view = buildTrendView(weekResponse(), BY_TYPE);

    expect(
      view.series.map(({ key, kind, colorSlot, total, visible }) => ({
        key,
        kind,
        colorSlot,
        total,
        visible,
      })),
    ).toEqual([
      { key: "cards", kind: "family", colorSlot: 1, total: 5, visible: true },
      { key: "moves", kind: "family", colorSlot: 2, total: 12, visible: true },
      { key: "notes", kind: "family", colorSlot: 3, total: 1, visible: true },
      { key: "runs", kind: "family", colorSlot: 4, total: 11, visible: true },
      { key: "setup", kind: "family", colorSlot: 5, total: 1, visible: true },
      { key: "people", kind: "family", colorSlot: 6, total: 1, visible: true },
    ]);
  });

  it("keeps a family with no events in the legend but drops `other` until it has events", () => {
    const view = buildTrendView(singleDayResponse(3), BY_TYPE);

    expect(view.series.map((series) => series.key)).toEqual([
      "cards",
      "moves",
      "notes",
      "runs",
      "setup",
      "people",
    ]);
    expect(view.series.find((series) => series.key === "moves")!.total).toBe(0);
  });

  it("adds `other` last, on the neutral slot, once a future event type lands in it", () => {
    const response = buildTrendResponse({
      days: 7,
      workspaceCreatedOn: "2026-01-01",
      actors: [CARLA],
      cells: [
        { day: LAST_DAY, family: "cards", actor: CARLA.key, count: 2 },
        { day: LAST_DAY, family: "other", actor: CARLA.key, count: 3 },
      ],
    });

    const view = buildTrendView(response, BY_TYPE);

    const last = view.series[view.series.length - 1]!;
    expect(view.series).toHaveLength(FAMILY_KEYS.length);
    expect(last).toMatchObject({ key: "other", colorSlot: "other", total: 3 });
    expect(countsOf(view.buckets[6]!)).toMatchObject({ cards: 2, other: 3 });
  });
});

describe("buildTrendView: colour by person", () => {
  it("makes each actor a series in ranking order, agents apart from people", () => {
    const view = buildTrendView(weekResponse(), BY_PERSON);

    expect(
      view.series.map(({ key, kind, name, colorSlot, total }) => ({
        key,
        kind,
        name,
        colorSlot,
        total,
      })),
    ).toEqual([
      { key: ATLAS.key, kind: "agent", name: "runner-atlas", colorSlot: 1, total: 15 },
      { key: CARLA.key, kind: "user", name: "Carla Méndez", colorSlot: 2, total: 13 },
      { key: TOMAS.key, kind: "user", name: "Tomás Rivera", colorSlot: 3, total: 3 },
    ]);
  });

  it("stacks each day by actor and reaches the same day totals as by type", () => {
    const byPerson = buildTrendView(weekResponse(), BY_PERSON);
    const byType = buildTrendView(weekResponse(), BY_TYPE);

    expect(countsOf(byPerson.buckets[1]!)).toEqual({
      [ATLAS.key]: 5,
      [CARLA.key]: 5,
      [TOMAS.key]: 0,
    });
    expect(byPerson.buckets.map((bucket) => bucket.total)).toEqual(
      byType.buckets.map((bucket) => bucket.total),
    );
    expect(byPerson.total).toBe(31);
  });

  it("keeps a removed agent as its own unnamed series", () => {
    const response = buildTrendResponse({
      days: 7,
      workspaceCreatedOn: "2026-01-01",
      actors: [{ key: "agent:gone", kind: "agent", name: null }, CARLA],
      cells: [
        { day: LAST_DAY, family: "runs", actor: "agent:gone", count: 9 },
        { day: LAST_DAY, family: "cards", actor: CARLA.key, count: 2 },
      ],
    });

    const view = buildTrendView(response, BY_PERSON);

    expect(view.series[0]).toMatchObject({
      key: "agent:gone",
      kind: "agent",
      name: null,
      total: 9,
    });
  });

  describe("with more than five actors", () => {
    // Eight named actors (80 down to 10) and a server-side bucket of three more.
    const named = [80, 70, 60, 50, 40, 30, 20, 10].map((total, index) => ({
      key: index === 0 ? "agent:r1" : `user:p${index + 1}`,
      kind: index === 0 ? ("agent" as const) : ("user" as const),
      name: `Actor ${index + 1}`,
      total,
    }));
    const crowdCells: DatedCell[] = named.map((actor) => ({
      day: LAST_DAY,
      family: "cards",
      actor: actor.key,
      count: actor.total,
    }));
    const crowd = () =>
      buildTrendResponse({
        days: 7,
        workspaceCreatedOn: "2026-01-01",
        actors: named,
        serverOthers: {
          memberCount: 3,
          cells: [{ day: LAST_DAY, family: "notes", count: 12 }],
        },
        cells: crowdCells,
      });

    it("shows the top five and folds the rest, server bucket included, into one others series", () => {
      const view = buildTrendView(crowd(), BY_PERSON);

      expect(view.series.map((series) => series.key)).toEqual([
        "agent:r1",
        "user:p2",
        "user:p3",
        "user:p4",
        "user:p5",
        "others",
      ]);
      expect(view.series.slice(0, 5).map((series) => series.colorSlot)).toEqual([
        1, 2, 3, 4, 5,
      ]);
      // 30 + 20 + 10 from the three named actors past fifth place, plus the
      // server's 12; three named plus the three the server already folded.
      expect(view.series[5]).toMatchObject({
        key: "others",
        kind: "others",
        name: null,
        colorSlot: "other",
        total: 72,
        memberCount: 6,
      });
      expect(view.total).toBe(372);
    });

    it("stacks the folded actors as a single top segment", () => {
      const view = buildTrendView(crowd(), BY_PERSON);
      const today = view.buckets[6]!;

      expect(today.segments.map((segment) => segment.key)).toEqual([
        "agent:r1",
        "user:p2",
        "user:p3",
        "user:p4",
        "user:p5",
        "others",
      ]);
      expect(countsOf(today).others).toBe(72);
      expect(today.total).toBe(372);
    });

    it("keeps an actor filtered from sixth place inside the others series", () => {
      const view = buildTrendView(crowd(), {
        ...BY_PERSON,
        actors: ["user:p7"],
      });

      expect(view.total).toBe(20);
      expect(view.series.find((series) => series.key === "others")).toMatchObject({
        visible: true,
        total: 20,
      });
      expect(view.buckets[6]!.segments.map((segment) => segment.key)).toEqual([
        "others",
      ]);
    });

    it("has no others series when five or fewer actors were active", () => {
      const view = buildTrendView(weekResponse(), BY_PERSON);

      expect(view.series.some((series) => series.kind === "others")).toBe(false);
    });
  });
});

describe("buildTrendView: the server's folds, one per kind", () => {
  // Past twelve named actors the server folds people and agents apart:
  // 4 people with 30 notes and 2 agents with 20 runs between them.
  function foldedResponse() {
    return buildTrendResponse({
      days: 7,
      workspaceCreatedOn: "2026-01-01",
      actors: [ATLAS, CARLA],
      serverFolds: [
        {
          key: PEOPLE_FOLD_KEY,
          foldedKind: "user",
          memberCount: 4,
          cells: [{ day: LAST_DAY, family: "notes", count: 30 }],
        },
        {
          key: AGENTS_FOLD_KEY,
          foldedKind: "agent",
          memberCount: 2,
          cells: [{ day: LAST_DAY, family: "runs", count: 20 }],
        },
      ],
      cells: [
        { day: LAST_DAY, family: "runs", actor: ATLAS.key, count: 30 },
        { day: LAST_DAY, family: "cards", actor: CARLA.key, count: 20 },
      ],
    });
  }

  function othersOf<T extends { kind: string }>(entries: T[]) {
    return entries.filter((entry) => entry.kind === "others");
  }

  it("splits people from agents by what each fold holds", () => {
    // People: Carla 20 and the people fold's 30. Agents: atlas 30 and the
    // agents fold's 20.
    expect(buildTrendView(foldedResponse(), BY_TYPE).split).toEqual({
      people: 50,
      agents: 50,
    });
  });

  it("counts a fold of agents as agents even when it is the only fold", () => {
    const response = buildTrendResponse({
      days: 7,
      workspaceCreatedOn: "2026-01-01",
      actors: [CARLA],
      serverFolds: [
        {
          key: AGENTS_FOLD_KEY,
          foldedKind: "agent",
          memberCount: 3,
          cells: [{ day: LAST_DAY, family: "runs", count: 75 }],
        },
      ],
      cells: [{ day: LAST_DAY, family: "cards", actor: CARLA.key, count: 25 }],
    });

    expect(buildTrendView(response, BY_TYPE).split).toEqual({
      people: 25,
      agents: 75,
    });
  });

  it("draws both folds as one others series that sums them", () => {
    const view = buildTrendView(foldedResponse(), BY_PERSON);

    expect(view.series.map((series) => series.kind)).toEqual([
      "agent",
      "user",
      "others",
    ]);
    expect(othersOf(view.series)).toEqual([
      expect.objectContaining({
        colorSlot: "other",
        total: 50,
        memberCount: 6,
        visible: true,
      }),
    ]);
    expect([...othersOf(view.series)[0]!.filterKeys].sort()).toEqual([
      AGENTS_FOLD_KEY,
      PEOPLE_FOLD_KEY,
    ]);
  });

  it("stacks every folded event, so no bar loses part of its height", () => {
    const today = buildTrendView(foldedResponse(), BY_PERSON).buckets.at(-1)!;

    expect(today.total).toBe(100);
    expect(today.segments.reduce((sum, segment) => sum + segment.count, 0)).toBe(100);
    expect(today.segments).toHaveLength(3);
  });

  it("offers both folds as a single choice in the people menu", () => {
    const view = buildTrendView(foldedResponse(), BY_TYPE);

    expect(view.actorOptions.map((option) => option.kind)).toEqual([
      "agent",
      "user",
      "others",
    ]);
    const [others] = othersOf(view.actorOptions);
    expect(others).toMatchObject({ total: 50, memberCount: 6 });
    // What choosing it selects: every fold, so the view narrows to their sum.
    expect([...others!.filterKeys].sort()).toEqual([
      AGENTS_FOLD_KEY,
      PEOPLE_FOLD_KEY,
    ]);
    expect(
      buildTrendView(foldedResponse(), { ...BY_TYPE, actors: others!.filterKeys })
        .total,
    ).toBe(50);
  });
});

describe("buildTrendView: a fold with nothing in it", () => {
  // Someone active only in the previous period: the server keeps an empty
  // fold of their kind so the previous cells have an entry to point at.
  function emptyFoldResponse(named = [ATLAS, CARLA]) {
    return buildTrendResponse({
      days: 7,
      workspaceCreatedOn: "2026-01-01",
      actors: named,
      serverFolds: [
        { key: PEOPLE_FOLD_KEY, foldedKind: "user", memberCount: 0, cells: [] },
      ],
      cells: named.map((actor, index) => ({
        day: LAST_DAY,
        family: "cards" as const,
        actor: actor.key,
        count: index === 0 ? 6 : 4,
      })),
      previous: [
        { family: "cards", actor: CARLA.key, count: 4 },
        { family: "cards", actor: PEOPLE_FOLD_KEY, count: 6 },
      ],
    });
  }

  it("is not a series when coloured by person", () => {
    const view = buildTrendView(emptyFoldResponse(), BY_PERSON);

    expect(view.series.map((series) => series.key)).toEqual([
      ATLAS.key,
      CARLA.key,
    ]);
  });

  it("is not offered in the people menu", () => {
    const view = buildTrendView(emptyFoldResponse(), BY_TYPE);

    expect(view.actorOptions.map((option) => option.key)).toEqual([
      ATLAS.key,
      CARLA.key,
    ]);
  });

  it("still feeds its previous activity into the unfiltered change", () => {
    // Guard: hiding the fold must not drop its previous cells. 10 now
    // against 4 + 6 before.
    expect(buildTrendView(emptyFoldResponse(), BY_TYPE).change).toEqual({
      kind: "flat",
      percent: 0,
    });
  });

  it("is shown when the client folds people into the same others series", () => {
    // Guard: seven named actors, so the last two fold on the client; the
    // empty server fold adds nobody to the count.
    const seven = [ATLAS, CARLA, TOMAS, ...[4, 5, 6, 7].map((n) => ({
      key: `user:p${n}`,
      kind: "user" as const,
      name: `Person ${n}`,
    }))];
    const view = buildTrendView(emptyFoldResponse(seven), BY_PERSON);

    expect(view.series.filter((series) => series.kind === "others")).toEqual([
      expect.objectContaining({ memberCount: 2, total: 8 }),
    ]);
  });

  it("lets the legend hide and show that others series like any other", () => {
    // Seven named actors fold two on the client; the empty server fold must
    // not ride along in what the series stands for, or a Ctrl click on it
    // would show it instead of hiding it.
    const seven = [ATLAS, CARLA, TOMAS, ...[4, 5, 6, 7].map((n) => ({
      key: `user:p${n}`,
      kind: "user" as const,
      name: `Person ${n}`,
    }))];
    const response = emptyFoldResponse(seven);
    const view = buildTrendView(response, BY_PERSON);
    const menuKeys = view.actorOptions.flatMap((option) => option.filterKeys);
    const others = view.series.find((series) => series.kind === "others")!;

    expect(others.filterKeys.filter((key) => !menuKeys.includes(key))).toEqual([]);

    const hidden = toggleSelection(view.selection.actors, others.filterKeys, menuKeys);
    const hiddenView = buildTrendView(response, { ...BY_PERSON, actors: hidden });
    expect(hiddenView.series.find((series) => series.kind === "others")).toMatchObject({
      visible: false,
      total: 8,
    });
    expect(hiddenView.total).toBe(view.total - 8);

    const hiddenOthers = hiddenView.series.find((series) => series.kind === "others")!;
    expect(
      toggleSelection(hiddenView.selection.actors, hiddenOthers.filterKeys, menuKeys),
    ).toEqual([]);
  });
});

describe("buildTrendView: filters applied over the cells", () => {
  it("isolates one family: only it is stacked and every number follows", () => {
    const view = buildTrendView(weekResponse(), {
      ...BY_TYPE,
      families: ["moves"],
    });

    expect(view.total).toBe(12);
    expect(view.buckets.map((bucket) => bucket.total)).toEqual([
      0, 2, 0, 4, 0, 0, 6,
    ]);
    for (const bucket of view.buckets) {
      expect(bucket.segments.map((segment) => segment.key)).toEqual(["moves"]);
    }
    expect(
      view.series.filter((series) => series.visible).map((series) => series.key),
    ).toEqual(["moves"]);
    // Friday had events, none of them moves: under this filter it is quiet.
    expect(view.quietCount).toBe(3);
    expect(view.busiest).toMatchObject({ start: "2026-11-29", total: 6 });
  });

  it("keeps the hidden families in the legend, in place and on their own colour", () => {
    const view = buildTrendView(weekResponse(), {
      ...BY_TYPE,
      families: ["moves"],
    });

    expect(
      view.series.map(({ key, colorSlot, visible }) => ({ key, colorSlot, visible })),
    ).toEqual([
      { key: "cards", colorSlot: 1, visible: false },
      { key: "moves", colorSlot: 2, visible: true },
      { key: "notes", colorSlot: 3, visible: false },
      { key: "runs", colorSlot: 4, visible: false },
      { key: "setup", colorSlot: 5, visible: false },
      { key: "people", colorSlot: 6, visible: false },
    ]);
  });

  it("hides one family and keeps the rest stacked in order", () => {
    const view = buildTrendView(weekResponse(), {
      ...BY_TYPE,
      families: ["cards", "moves", "notes", "setup", "people"],
    });

    expect(view.total).toBe(20);
    expect(view.buckets[1]!.segments.map((segment) => segment.key)).toEqual([
      "cards",
      "moves",
      "notes",
      "setup",
      "people",
    ]);
    expect(view.buckets.map((bucket) => bucket.total)).toEqual([
      0, 5, 0, 5, 4, 0, 6,
    ]);
    expect(view.series.find((series) => series.key === "runs")!.visible).toBe(
      false,
    );
  });

  it("applies the people filter to a chart coloured by type", () => {
    const view = buildTrendView(weekResponse(), {
      ...BY_TYPE,
      actors: [TOMAS.key],
    });

    expect(view.total).toBe(3);
    expect(view.buckets.map((bucket) => bucket.total)).toEqual([
      0, 0, 0, 1, 2, 0, 0,
    ]);
    expect(
      view.series.map((series) => [series.key, series.total]),
    ).toEqual([
      ["cards", 2],
      ["moves", 0],
      ["notes", 1],
      ["runs", 0],
      ["setup", 0],
      ["people", 0],
    ]);
  });

  it("applies the type filter to a chart coloured by person without repainting anyone", () => {
    const unfiltered = buildTrendView(weekResponse(), BY_PERSON);
    const view = buildTrendView(weekResponse(), {
      ...BY_PERSON,
      families: ["cards"],
    });

    // runner-atlas has no card events, yet stays first and stays on slot 1.
    expect(
      view.series.map(({ key, colorSlot, total }) => ({ key, colorSlot, total })),
    ).toEqual([
      { key: ATLAS.key, colorSlot: 1, total: 0 },
      { key: CARLA.key, colorSlot: 2, total: 3 },
      { key: TOMAS.key, colorSlot: 3, total: 2 },
    ]);
    expect(view.series.map((series) => series.colorSlot)).toEqual(
      unfiltered.series.map((series) => series.colorSlot),
    );
    expect(view.total).toBe(5);
  });

  it("isolates one person in a chart coloured by person", () => {
    const view = buildTrendView(weekResponse(), {
      ...BY_PERSON,
      actors: [CARLA.key],
    });

    expect(view.total).toBe(13);
    expect(
      view.series.map(({ key, colorSlot, visible }) => ({ key, colorSlot, visible })),
    ).toEqual([
      { key: ATLAS.key, colorSlot: 1, visible: false },
      { key: CARLA.key, colorSlot: 2, visible: true },
      { key: TOMAS.key, colorSlot: 3, visible: false },
    ]);
    expect(view.buckets[1]!.segments).toEqual([{ key: CARLA.key, count: 5 }]);
  });

  it("combines both filters", () => {
    const view = buildTrendView(weekResponse(), {
      ...BY_TYPE,
      families: ["moves", "runs"],
      actors: [ATLAS.key],
    });

    // atlas: runs 5 (Tue), moves 4 (Thu), runs 6 (Sun).
    expect(view.total).toBe(15);
    expect(view.buckets.map((bucket) => bucket.total)).toEqual([
      0, 5, 0, 4, 0, 0, 6,
    ]);
  });

  it("returns an all-zero view when the filters match nothing", () => {
    const view = buildTrendView(weekResponse(), {
      ...BY_TYPE,
      families: ["people"],
      actors: [ATLAS.key],
    });

    expect(view.total).toBe(0);
    expect(view.buckets).toHaveLength(7);
    expect(view.buckets.every((bucket) => bucket.total === 0)).toBe(true);
    expect(view.busiest).toBeNull();
    expect(view.split).toBeNull();
    // Monday still predates the workspace, whatever the filter, and today is
    // not over: Tue 24 to Sat 28 are the quiet days.
    expect(view.buckets[0]!.quiet).toBe(false);
    expect(view.quietCount).toBe(5);
  });

  it("ignores a selected key the response does not contain", () => {
    const view = buildTrendView(weekResponse(), {
      ...BY_TYPE,
      actors: ["user:left-the-workspace"],
      families: ["no-such-family"],
    });

    expect(view.total).toBe(31);
    expect(view.series.every((series) => series.visible)).toBe(true);
  });
});

describe("buildTrendView: weekly blocks for the 90 day view", () => {
  // 91 days, Mon 31 Aug to Sun 29 Nov. Day index i carries i + 1 card events
  // from index 14 on, so block k (k >= 2) totals 49k + 28.
  function quarterResponse() {
    const days = isoDaysEnding(LAST_DAY, 91);
    return buildTrendResponse({
      days: 91,
      workspaceCreatedOn: "2026-09-10",
      actors: [CARLA],
      cells: days.slice(14).map((day, offset) => ({
        day,
        family: "cards",
        actor: CARLA.key,
        count: offset + 15,
      })),
    });
  }
  const WEEKLY = { ...BY_TYPE, weekly: true } as const;

  it("folds 91 days into 13 seven-day blocks that end today", () => {
    const view = buildTrendView(quarterResponse(), WEEKLY);

    expect(view.buckets).toHaveLength(13);
    expect(view.buckets[0]).toMatchObject({
      start: "2026-08-31",
      end: "2026-09-06",
    });
    expect(view.buckets[11]).toMatchObject({
      start: "2026-11-16",
      end: "2026-11-22",
    });
    expect(view.buckets[12]).toMatchObject({
      start: "2026-11-23",
      end: LAST_DAY,
    });
  });

  it("sums each block's seven days and loses no events", () => {
    const response = quarterResponse();
    const view = buildTrendView(response, WEEKLY);

    expect(view.buckets.map((bucket) => bucket.total)).toEqual([
      0, 0, 126, 175, 224, 273, 322, 371, 420, 469, 518, 567, 616,
    ]);
    expect(view.total).toBe(response.total);
    expect(countsOf(view.buckets[12]!).cards).toBe(616);
  });

  it("marks the block holding today as partial and shades no weekends", () => {
    const view = buildTrendView(quarterResponse(), WEEKLY);

    expect(view.buckets.filter((bucket) => bucket.partial)).toEqual([
      view.buckets[12],
    ]);
    expect(view.buckets.some((bucket) => bucket.weekend)).toBe(false);
  });

  it("counts a block as quiet only if the workspace existed for part of it", () => {
    const view = buildTrendView(quarterResponse(), WEEKLY);

    // Created Thu 10 Sep: the block ending 6 Sep predates it, the block of
    // 7 to 13 Sep contains it and had no events.
    expect(view.buckets[0]).toMatchObject({ beforeWorkspace: true, quiet: false });
    expect(view.buckets[1]).toMatchObject({ beforeWorkspace: false, quiet: true });
    expect(view.quietCount).toBe(1);
  });

  it("never counts the week in progress as quiet", () => {
    const response = buildTrendResponse({
      days: 91,
      workspaceCreatedOn: "2026-01-01",
      actors: [CARLA],
      cells: [{ day: "2026-11-20", family: "cards", actor: CARLA.key, count: 2 }],
    });

    const view = buildTrendView(response, WEEKLY);

    expect(view.buckets.at(-1)).toMatchObject({ partial: true, total: 0, quiet: false });
    // Thirteen blocks: the one holding the 20th had events, this week is not over.
    expect(view.quietCount).toBe(11);
  });

  it("reports the busiest block with its first and last day", () => {
    const view = buildTrendView(quarterResponse(), WEEKLY);

    expect(view.busiest).toEqual({
      start: "2026-11-23",
      end: LAST_DAY,
      total: 616,
    });
  });

  it("scales the axis to the tallest block, not the tallest day", () => {
    const view = buildTrendView(quarterResponse(), WEEKLY);

    expect(view.axis.max).toBeGreaterThanOrEqual(616);
  });
});

describe("buildTrendView: summary numbers", () => {
  it("reports an increase against the previous period as a rounded percentage", () => {
    // 31 now, 20 before.
    expect(buildTrendView(weekResponse(), BY_TYPE).change).toEqual({
      kind: "up",
      percent: 55,
    });
  });

  it("reports a decrease as a positive percentage with its own kind", () => {
    expect(buildTrendView(singleDayResponse(30, 40), BY_TYPE).change).toEqual({
      kind: "down",
      percent: 25,
    });
  });

  it("reports no change when both periods match", () => {
    expect(buildTrendView(singleDayResponse(8, 8), BY_TYPE).change).toMatchObject(
      { kind: "flat" },
    );
  });

  it("does not divide by zero when the previous period was empty", () => {
    const change = buildTrendView(singleDayResponse(8, 0), BY_TYPE).change;

    expect(change.kind).toBe("noPrevious");
    expect(Number.isFinite(change.percent)).toBe(true);
  });

  it("treats two empty periods as no previous activity", () => {
    expect(buildTrendView(singleDayResponse(0, 0), BY_TYPE).change.kind).toBe(
      "noPrevious",
    );
  });

  it("still reads 899% as a percentage and switches to large at ten times, +900%", () => {
    // "10x or more" is what the large kind says, so it starts at 10x.
    expect(buildTrendView(singleDayResponse(999, 100), BY_TYPE).change).toEqual(
      { kind: "up", percent: 899 },
    );
    expect(
      buildTrendView(singleDayResponse(1000, 100), BY_TYPE).change.kind,
    ).toBe("large");
    expect(buildTrendView(singleDayResponse(30, 3), BY_TYPE).change.kind).toBe(
      "large",
    );
    expect(buildTrendView(singleDayResponse(500, 1), BY_TYPE).change.kind).toBe(
      "large",
    );
  });

  it("decides ten times on the raw counts, so 9.996x is not rounded up into it", () => {
    // +899.6% rounds to 900, but 9996 is still short of ten times 1000.
    expect(buildTrendView(singleDayResponse(9996, 1000), BY_TYPE).change).toEqual(
      { kind: "up", percent: 900 },
    );
    expect(
      buildTrendView(singleDayResponse(10000, 1000), BY_TYPE).change.kind,
    ).toBe("large");
  });

  it("compares like with like: the previous period follows the active filters", () => {
    // moves: 12 now against 6 before.
    expect(
      buildTrendView(weekResponse(), { ...BY_TYPE, families: ["moves"] }).change,
    ).toEqual({ kind: "up", percent: 100 });
    // Tomás did nothing in the previous period.
    expect(
      buildTrendView(weekResponse(), { ...BY_TYPE, actors: [TOMAS.key] }).change
        .kind,
    ).toBe("noPrevious");
    // Carla: 13 now against 4 before.
    expect(
      buildTrendView(weekResponse(), { ...BY_TYPE, actors: [CARLA.key] }).change,
    ).toEqual({ kind: "up", percent: 225 });
  });

  it("names the busiest day and its total", () => {
    expect(buildTrendView(weekResponse(), BY_TYPE).busiest).toEqual({
      start: LAST_DAY,
      end: LAST_DAY,
      total: 12,
    });
  });

  it("names the earliest day when two days tie for busiest", () => {
    const response = buildTrendResponse({
      days: 7,
      workspaceCreatedOn: "2026-01-01",
      actors: [CARLA],
      cells: [
        { day: "2026-11-25", family: "cards", actor: CARLA.key, count: 7 },
        { day: "2026-11-27", family: "cards", actor: CARLA.key, count: 7 },
      ],
    });

    expect(buildTrendView(response, BY_TYPE).busiest).toMatchObject({
      start: "2026-11-25",
      total: 7,
    });
  });

  it("splits the total between people and agents in whole percentages that add up", () => {
    // atlas 15 of 31.
    expect(buildTrendView(weekResponse(), BY_TYPE).split).toEqual({
      people: 52,
      agents: 48,
    });
  });

  it("recomputes the split under a filter", () => {
    // moves: Carla 8, atlas 4.
    expect(
      buildTrendView(weekResponse(), { ...BY_TYPE, families: ["moves"] }).split,
    ).toEqual({ people: 67, agents: 33 });
    expect(
      buildTrendView(weekResponse(), { ...BY_TYPE, actors: [ATLAS.key] }).split,
    ).toEqual({ people: 0, agents: 100 });
  });

  it("counts a fold by the kind it says it holds, not as people by default", () => {
    // Replaces "the others bucket counts as people": the server now folds
    // people and agents apart and names what each fold holds.
    const response = buildTrendResponse({
      days: 7,
      workspaceCreatedOn: "2026-01-01",
      actors: [ATLAS, CARLA],
      serverFolds: [
        {
          key: AGENTS_FOLD_KEY,
          foldedKind: "agent",
          memberCount: 4,
          cells: [{ day: LAST_DAY, family: "runs", count: 30 }],
        },
      ],
      cells: [
        { day: LAST_DAY, family: "runs", actor: ATLAS.key, count: 50 },
        { day: LAST_DAY, family: "cards", actor: CARLA.key, count: 20 },
      ],
    });

    // People: Carla 20; agents: atlas 50 plus the folded 30.
    expect(buildTrendView(response, BY_TYPE).split).toEqual({
      people: 20,
      agents: 80,
    });
  });

  it("gives the same summary whichever way the chart is coloured", () => {
    const byType = buildTrendView(weekResponse(), BY_TYPE);
    const byPerson = buildTrendView(weekResponse(), BY_PERSON);

    expect(byPerson.total).toBe(byType.total);
    expect(byPerson.change).toEqual(byType.change);
    expect(byPerson.busiest).toEqual(byType.busiest);
    expect(byPerson.quietCount).toBe(byType.quietCount);
    expect(byPerson.split).toEqual(byType.split);
  });
});

describe("buildTrendView: axis", () => {
  const ROUND_LEADING_DIGITS = [1, 2, 5];

  function expectRoundTicks(peak: number) {
    const { axis } = buildTrendView(singleDayResponse(peak), BY_TYPE);
    const { ticks, max } = axis;

    expect(ticks[0]).toBe(0);
    expect(ticks[ticks.length - 1]).toBe(max);
    expect(max).toBeGreaterThanOrEqual(peak);
    // Three or four hairlines above the baseline at most, never a ladder.
    expect(ticks.length).toBeGreaterThanOrEqual(3);
    expect(ticks.length).toBeLessThanOrEqual(5);

    const step = ticks[1]! - ticks[0]!;
    ticks.forEach((tick, index) => expect(tick).toBe(index * step));
    expect(Number.isInteger(step)).toBe(true);
    const magnitude = 10 ** Math.floor(Math.log10(step));
    expect(ROUND_LEADING_DIGITS).toContain(step / magnitude);
    return { step, max };
  }

  it.each([4, 7, 9, 12, 45, 81, 135, 201, 2_000, 12_345])(
    "uses evenly spaced round ticks from zero that just clear a peak of %i",
    (peak) => {
      const { step, max } = expectRoundTicks(peak);

      // The top tick is the first one at or above the peak: no empty band.
      expect(max - step).toBeLessThan(peak);
    },
  );

  it.each([1, 2, 3])(
    "never puts the top of the axis below 4, so a peak of %i is not a full-height wall",
    (peak) => {
      const { max } = expectRoundTicks(peak);

      expect(max).toBe(4);
    },
  );

  it("keeps a zero-based axis when nothing matches", () => {
    const { axis } = buildTrendView(singleDayResponse(0), BY_TYPE);

    expect(axis.ticks[0]).toBe(0);
    expect(axis.max).toBe(4);
  });

  it("rescales to the filtered data", () => {
    const all = buildTrendView(weekResponse(), BY_TYPE).axis.max;
    const notesOnly = buildTrendView(weekResponse(), {
      ...BY_TYPE,
      families: ["notes"],
    }).axis.max;

    expect(all).toBeGreaterThanOrEqual(12);
    expect(notesOnly).toBe(4);
  });
});

describe("legend selection, shared with the filter menus", () => {
  const ALL = ["cards", "moves", "notes"];

  it("isolates the chosen key when everything is showing", () => {
    expect(isolateSelection([], "moves")).toEqual(["moves"]);
  });

  it("restores everything when the isolated key is chosen again", () => {
    expect(isolateSelection(["moves"], "moves")).toEqual([]);
  });

  it("moves the isolation to another key", () => {
    expect(isolateSelection(["moves"], "cards")).toEqual(["cards"]);
    expect(isolateSelection(["cards", "notes"], "moves")).toEqual(["moves"]);
  });

  it("toggles one key off without isolating", () => {
    expect(toggleSelection([], "moves", ALL)).toEqual(["cards", "notes"]);
  });

  it("toggles a key back on, keeping the canonical order", () => {
    expect(toggleSelection(["notes"], "cards", ALL)).toEqual(["cards", "notes"]);
  });

  it("collapses a full selection back to the empty 'everything' state", () => {
    expect(toggleSelection(["cards", "notes"], "moves", ALL)).toEqual([]);
  });

  it("never leaves nothing showing: hiding the last key restores everything", () => {
    expect(toggleSelection(["moves"], "moves", ALL)).toEqual([]);
  });
});

describe("menu selection: checking narrows, unchecking widens", () => {
  const ALL = ["cards", "moves", "notes"];

  it("narrows to the first key checked", () => {
    expect(chooseSelection([], "moves", ALL)).toEqual(["moves"]);
  });

  it("adds a second key in canonical order", () => {
    expect(chooseSelection(["notes"], "cards", ALL)).toEqual(["cards", "notes"]);
  });

  it("removes a checked key", () => {
    expect(chooseSelection(["cards", "notes"], "notes", ALL)).toEqual(["cards"]);
  });

  it("returns to everything when the last key is unchecked or all are checked", () => {
    expect(chooseSelection(["moves"], "moves", ALL)).toEqual([]);
    expect(chooseSelection(["cards", "notes"], "moves", ALL)).toEqual([]);
  });
});
