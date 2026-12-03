// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { vi } from "vitest";
import type { ActivityTrendActor, ActivityTrendRead } from "@/types/dashboard";

export const FAMILY_KEYS = [
  "cards",
  "moves",
  "notes",
  "runs",
  "setup",
  "people",
  "other",
] as const;
export type FamilyKey = (typeof FAMILY_KEYS)[number];

type NamedActor = Pick<ActivityTrendActor, "key" | "kind" | "name">;

export const ATLAS: NamedActor = {
  key: "agent:a1",
  kind: "agent",
  name: "runner-atlas",
};
export const CARLA: NamedActor = {
  key: "user:u1",
  kind: "user",
  name: "Carla Méndez",
};
export const TOMAS: NamedActor = {
  key: "user:u2",
  kind: "user",
  name: "Tomás Rivera",
};

export interface DatedCell {
  day: string;
  family: FamilyKey;
  actor: string;
  count: number;
}

export interface PreviousCell {
  family: FamilyKey;
  actor: string;
  count: number;
}

// Sunday. Every fixture window ends here, so "today" never comes from the clock.
export const LAST_DAY = "2026-11-29";

const MS_PER_DAY = 86_400_000;

/** `count` consecutive ISO days ending on `lastDay`, oldest first. */
export function isoDaysEnding(lastDay: string, count: number): string[] {
  // UTC arithmetic on a date-only string: the machine's zone never enters.
  const end = Date.parse(`${lastDay}T00:00:00Z`);
  return Array.from({ length: count }, (_, index) =>
    new Date(end - (count - 1 - index) * MS_PER_DAY).toISOString().slice(0, 10),
  );
}

/**
 * One of the server's folds past its twelve named actors. The server folds by
 * kind, so there is at most one per `foldedKind`; the client must tell folds
 * apart by `kind: "others"` and `folded_kind`, never by key.
 */
export interface ServerFold {
  key: string;
  foldedKind: "user" | "agent";
  memberCount: number;
  cells: Omit<DatedCell, "actor">[];
}

export const PEOPLE_FOLD_KEY = "others:user";
export const AGENTS_FOLD_KEY = "others:agent";

interface BuildOptions {
  days: number;
  lastDay?: string;
  timezone?: string;
  workspaceCreatedOn: string;
  /** In server order: totals descending. The builder does not re-sort. */
  actors: NamedActor[];
  /** Server-side people fold, already folded, keyed `others`. Appended after `actors`. */
  serverOthers?: { memberCount: number; cells: Omit<DatedCell, "actor">[] };
  /** Server-side folds by kind, appended after `actors` (and `serverOthers`). */
  serverFolds?: ServerFold[];
  cells: DatedCell[];
  previous?: PreviousCell[];
}

const OTHERS_KEY = "others";

export function buildTrendResponse({
  days,
  lastDay = LAST_DAY,
  timezone = "America/Santiago",
  workspaceCreatedOn,
  actors,
  serverOthers,
  serverFolds = [],
  cells,
  previous = [],
}: BuildOptions): ActivityTrendRead {
  const dayAxis = isoDaysEnding(lastDay, days);
  const actorKeys = [
    ...actors.map((actor) => actor.key),
    ...(serverOthers ? [OTHERS_KEY] : []),
    ...serverFolds.map((fold) => fold.key),
  ];
  const allCells: DatedCell[] = [
    ...cells,
    ...(serverOthers?.cells ?? []).map((cell) => ({ ...cell, actor: OTHERS_KEY })),
    ...serverFolds.flatMap((fold) =>
      fold.cells.map((cell) => ({ ...cell, actor: fold.key })),
    ),
  ];
  // Cells dated outside the window are dropped, so one dated cell list can back
  // the 7, 30 and 91 day responses alike.
  const inWindow = allCells.filter((cell) => dayAxis.includes(cell.day));

  const totalFor = (actorKey: string) =>
    inWindow
      .filter((cell) => cell.actor === actorKey)
      .reduce((sum, cell) => sum + cell.count, 0);

  const previousAxis = isoDaysEnding(
    new Date(Date.parse(`${dayAxis[0]}T00:00:00Z`) - MS_PER_DAY)
      .toISOString()
      .slice(0, 10),
    days,
  );

  return {
    timezone,
    days: dayAxis,
    workspace_created_on: workspaceCreatedOn,
    families: FAMILY_KEYS.map((key) => ({ key })),
    actors: [
      ...actors.map((actor) => ({ ...actor, total: totalFor(actor.key) })),
      ...(serverOthers
        ? [
            {
              key: OTHERS_KEY,
              kind: "others" as const,
              name: null,
              total: totalFor(OTHERS_KEY),
              member_count: serverOthers.memberCount,
              folded_kind: "user" as const,
            },
          ]
        : []),
      ...serverFolds.map((fold) => ({
        key: fold.key,
        kind: "others" as const,
        name: null,
        total: totalFor(fold.key),
        member_count: fold.memberCount,
        folded_kind: fold.foldedKind,
      })),
    ],
    cells: inWindow.map((cell): [number, number, number, number] => [
      dayAxis.indexOf(cell.day),
      FAMILY_KEYS.indexOf(cell.family),
      actorKeys.indexOf(cell.actor),
      cell.count,
    ]),
    previous: {
      start: previousAxis[0]!,
      end: previousAxis[previousAxis.length - 1]!,
      cells: previous.map((cell): [number, number, number] => [
        FAMILY_KEYS.indexOf(cell.family),
        actorKeys.indexOf(cell.actor),
        cell.count,
      ]),
    },
    total: inWindow.reduce((sum, cell) => sum + cell.count, 0),
  };
}

/*
 * WEEK: Mon 23 Nov to Sun 29 Nov 2026 (today). The workspace was created on
 * Tue 24, so Monday is "did not exist", not "quiet".
 *
 *   day        cards moves notes runs setup people | total
 *   Mon 23       .     .     .     .    .     .    |   (before workspace)
 *   Tue 24      3c    2c     .    5a    .     .    |  10
 *   Wed 25       .     .     .     .    .     .    |   0  quiet
 *   Thu 26       .    4a    1t     .    .     .    |   5
 *   Fri 27      2t     .     .     .   1c    1c    |   4
 *   Sat 28       .     .     .     .    .     .    |   0  quiet
 *   Sun 29       .    6c     .    6a    .     .    |  12  today
 *   family       5    12     1    11    1     1    |  31
 *
 * a = runner-atlas (agent, 15), c = Carla (13), t = Tomás (3).
 * Previous 7 days: cards 4 (Carla), moves 6 (atlas), runs 10 (atlas) = 20.
 */
export const WEEK_CELLS: DatedCell[] = [
  { day: "2026-11-24", family: "cards", actor: CARLA.key, count: 3 },
  { day: "2026-11-24", family: "moves", actor: CARLA.key, count: 2 },
  { day: "2026-11-24", family: "runs", actor: ATLAS.key, count: 5 },
  { day: "2026-11-26", family: "moves", actor: ATLAS.key, count: 4 },
  { day: "2026-11-26", family: "notes", actor: TOMAS.key, count: 1 },
  { day: "2026-11-27", family: "cards", actor: TOMAS.key, count: 2 },
  { day: "2026-11-27", family: "setup", actor: CARLA.key, count: 1 },
  { day: "2026-11-27", family: "people", actor: CARLA.key, count: 1 },
  { day: "2026-11-29", family: "moves", actor: CARLA.key, count: 6 },
  { day: "2026-11-29", family: "runs", actor: ATLAS.key, count: 6 },
];

export function weekResponse(): ActivityTrendRead {
  return buildTrendResponse({
    days: 7,
    workspaceCreatedOn: "2026-11-24",
    actors: [ATLAS, CARLA, TOMAS],
    cells: WEEK_CELLS,
    previous: [
      { family: "cards", actor: CARLA.key, count: 4 },
      { family: "moves", actor: ATLAS.key, count: 6 },
      { family: "runs", actor: ATLAS.key, count: 10 },
    ],
  });
}

/*
 * PANEL: four active days inside the last 30, everything else quiet. The
 * workspace predates every window, so no bucket is "did not exist" at 7 or 30
 * days.
 *
 *   Sat 14 Nov  moves 9c, notes 8t, cards 6c, runs 2a, setup 1c   =  26
 *   Sun 15 Nov  moves 80a, cards 30c, runs 25a                    = 135  busiest
 *   Thu 26 Nov  cards 4t                                          =   4
 *   Sun 29 Nov  moves 6c, runs 6a  (today)                        =  12
 *                                                          total  = 177
 *
 *   families: cards 40, moves 95, notes 8, runs 33, setup 1, people 0, other 0
 *   actors:   runner-atlas 113 (agent), Carla 52, Tomás 12
 *   previous 30 days: moves 100 (atlas), cards 50 (Carla) = 150, so +18%.
 */
export const PANEL_CELLS: DatedCell[] = [
  { day: "2026-11-14", family: "moves", actor: CARLA.key, count: 9 },
  { day: "2026-11-14", family: "notes", actor: TOMAS.key, count: 8 },
  { day: "2026-11-14", family: "cards", actor: CARLA.key, count: 6 },
  { day: "2026-11-14", family: "runs", actor: ATLAS.key, count: 2 },
  { day: "2026-11-14", family: "setup", actor: CARLA.key, count: 1 },
  { day: "2026-11-15", family: "moves", actor: ATLAS.key, count: 80 },
  { day: "2026-11-15", family: "cards", actor: CARLA.key, count: 30 },
  { day: "2026-11-15", family: "runs", actor: ATLAS.key, count: 25 },
  { day: "2026-11-26", family: "cards", actor: TOMAS.key, count: 4 },
  { day: "2026-11-29", family: "moves", actor: CARLA.key, count: 6 },
  { day: "2026-11-29", family: "runs", actor: ATLAS.key, count: 6 },
];

export const PANEL_TOTAL = 177;

export function panelResponse(
  days: number,
  overrides: Partial<BuildOptions> = {},
): ActivityTrendRead {
  return buildTrendResponse({
    days,
    workspaceCreatedOn: "2026-10-15",
    actors: [ATLAS, CARLA, TOMAS],
    cells: PANEL_CELLS,
    previous: [
      { family: "moves", actor: ATLAS.key, count: 100 },
      { family: "cards", actor: CARLA.key, count: 50 },
    ],
    ...overrides,
  });
}

export function emptyResponse(days: number): ActivityTrendRead {
  return buildTrendResponse({
    days,
    workspaceCreatedOn: "2026-10-15",
    actors: [],
    cells: [],
  });
}

/**
 * Pins what the browser reports as its own zone. Without this the request and
 * the footnote would follow whichever machine runs the suite.
 */
export function stubBrowserTimeZone(timeZone: string) {
  const original = Intl.DateTimeFormat.prototype.resolvedOptions;
  return vi
    .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
    .mockImplementation(function (this: Intl.DateTimeFormat) {
      return { ...original.call(this), timeZone };
    });
}
