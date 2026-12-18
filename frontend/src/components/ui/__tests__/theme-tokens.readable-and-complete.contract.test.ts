// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  INDEX_CSS,
  blockBody,
  contrast,
  resolveColor,
  topLevelDeclarations,
  withoutComments,
  type Tokens,
} from "./theme-color-math";

// The light theme is the @theme block; each dark block overrides it. Every
// pairing below is one the product actually paints, so a failure here is a
// page someone cannot read, not a style preference.

const css = withoutComments(INDEX_CSS);

it("keeps wrapped editor prompts in the paper at the full muted ink contrast", () => {
  const prompt = blockBody(css, "p.is-editor-empty:first-child::before {");
  expect(prompt).toContain("var(--color-muted-foreground)");
  expect(prompt).not.toMatch(/opacity:\s*0?\./);
  expect(prompt).not.toMatch(/height:\s*0/);
});
const LIGHT_BLOCK = topLevelDeclarations(blockBody(css, "@theme {"));
const DARK_ATTRIBUTE_BLOCK = topLevelDeclarations(blockBody(css, ':root[data-theme="dark"] {'));
const DARK_SYSTEM_BLOCK = topLevelDeclarations(blockBody(css, ':root:not([data-theme="light"]) {'));
const SHELL_BLOCK = topLevelDeclarations(blockBody(css, ":root {"));
const ROOT_FONT_PX = 14;

const THEMES: [string, Tokens][] = [
  ["light", LIGHT_BLOCK],
  ["dark (data-theme)", { ...LIGHT_BLOCK, ...DARK_ATTRIBUTE_BLOCK }],
  ["dark (system preference)", { ...LIGHT_BLOCK, ...DARK_SYSTEM_BLOCK }],
];

const TEXT = 4.5;
const NON_TEXT = 3;

const READING_SURFACES = [
  "background",
  "card",
  "popover",
  "paper",
  "surface-1",
  "surface-2",
  "surface-3",
] as const;
const BODY_AND_SECONDARY_TEXT = ["foreground", "ink-2", "muted-foreground"] as const;
const STATE_INKS = ["live", "waiting", "failure"] as const;
const STATE_INK_SURFACES = ["background", "card", "popover", "paper"] as const;
const CONTROL_SURFACES = ["background", "card", "popover", "paper"] as const;

const FILL_AND_INK_PAIRS = [
  ["primary", "primary-foreground"],
  ["waiting-fill", "waiting-fill-foreground"],
  ["failure-fill", "failure-fill-foreground"],
  ["failure-soft", "failure-soft-foreground"],
  ["live-soft", "live-soft-foreground"],
  ["sidebar-active", "sidebar-active-foreground"],
  ["card", "card-foreground"],
  ["popover", "popover-foreground"],
  ["secondary", "secondary-foreground"],
  ["accent", "accent-foreground"],
  ["muted", "muted-foreground"],
  ["sidebar-accent", "sidebar-accent-foreground"],
] as const;

const RAIL_TEXT = ["sidebar-foreground", "sidebar-muted-foreground", "sidebar-primary"] as const;

// Legacy utilities that pages nobody redesigns tonight still use. Tailwind's
// `bg-x/16` composites the colour over the canvas in sRGB, which `in srgb`
// mixing reproduces exactly for an opaque canvas.
const LEGACY_TEXT_ON_CANVAS = [
  "primary",
  "destructive",
  "error-ink",
  "success-foreground",
  "warning-foreground",
  "info-foreground",
  "info",
] as const;
const LEGACY_TEXT_ON_OWN_TINT = [
  ["success", 16, "success-foreground"],
  ["warning", 24, "warning-foreground"],
  ["info", 18, "info-foreground"],
  ["destructive", 15, "destructive"],
] as const;

// Section 10 of the redesign brief: names other lanes build against.
const SHARED_COLOR_TOKENS = [
  "background",
  "foreground",
  "card",
  "popover",
  "primary",
  "secondary",
  "muted",
  "muted-foreground",
  "accent",
  "border",
  "input",
  "ring",
  "surface-1",
  "surface-2",
  "surface-3",
  "sidebar-background",
  "sidebar-foreground",
  "sidebar-primary",
  "sidebar-primary-foreground",
  "sidebar-accent",
  "sidebar-accent-foreground",
  "sidebar-border",
  "sidebar-ring",
  "success",
  "warning",
  "error",
  "info",
  "data-1",
  "series-1",
  "series-other",
  "ink-2",
  "rule-strong",
  "control",
  "paper",
  "paper-rule",
  "live",
  "live-soft",
  "live-soft-foreground",
  "waiting",
  "waiting-fill",
  "waiting-fill-foreground",
  "failure",
  "failure-fill",
  "failure-fill-foreground",
  "failure-soft",
  "failure-soft-foreground",
  "share-backlog",
  "share-review",
  "share-done",
  "sidebar-muted-foreground",
  "sidebar-active",
  "sidebar-active-foreground",
  "sidebar-field",
] as const;

// Chart categories keep one value in both themes by design.
const THEME_INDEPENDENT = /^--color-data-\d+$/;
const LITERAL_COLOR = /^(#[0-9a-f]{6}|oklch\(|oklab\()/i;

const color = (token: string, tokens: Tokens) => resolveColor(`var(--color-${token})`, tokens);

function ratioOf(foreground: string, surface: string, tokens: Tokens) {
  return contrast(color(foreground, tokens), color(surface, tokens));
}

function failures(pairs: [string, string][], minimum: number, tokens: Tokens) {
  return pairs.flatMap(([foreground, surface]) => {
    const ratio = ratioOf(foreground, surface, tokens);
    return ratio < minimum ? [`${foreground} on ${surface}: ${ratio.toFixed(2)}:1`] : [];
  });
}

const every = <A extends string, B extends string>(first: readonly A[], second: readonly B[]) =>
  first.flatMap((a) => second.map((b) => [a, b] as [string, string]));

describe("theme tokens: readable in both themes", () => {
  describe.each(THEMES)("%s theme", (_theme, tokens) => {
    it("keeps body and secondary text at 4.5:1 on every reading surface", () => {
      expect(failures(every(BODY_AND_SECONDARY_TEXT, READING_SURFACES), TEXT, tokens)).toEqual([]);
    });

    it("keeps rail text at 4.5:1 on the rail", () => {
      expect(
        failures(every(RAIL_TEXT, ["sidebar-background"] as const), TEXT, tokens),
      ).toEqual([]);
    });

    it("keeps the state inks at 4.5:1 on the canvas, raised and reading surfaces", () => {
      expect(failures(every(STATE_INKS, STATE_INK_SURFACES), TEXT, tokens)).toEqual([]);
    });

    it("keeps every fill legible under its own ink at 4.5:1", () => {
      expect(
        failures(
          FILL_AND_INK_PAIRS.map(([fill, ink]) => [ink, fill] as [string, string]),
          TEXT,
          tokens,
        ),
      ).toEqual([]);
    });

    it("keeps the control boundary and the focus ring at 3:1", () => {
      expect(failures(every(["control", "input", "ring"] as const, CONTROL_SURFACES), NON_TEXT, tokens)).toEqual([]);
    });

    it("keeps a field on the rail legible and bounded on its own fill", () => {
      expect([
        ...failures([["control", "sidebar-field"]], NON_TEXT, tokens),
        ...failures(every(["sidebar-foreground", "sidebar-muted-foreground"] as const, ["sidebar-field"] as const), TEXT, tokens),
      ]).toEqual([]);
    });

    it("keeps the legacy status utilities legible on the canvas and on their own tints", () => {
      const onCanvas = failures(every(LEGACY_TEXT_ON_CANVAS, ["background", "card"] as const), TEXT, tokens);
      const onTint = LEGACY_TEXT_ON_OWN_TINT.flatMap(([base, percent, ink]) => {
        const tint = resolveColor(
          `color-mix(in srgb, var(--color-${base}) ${percent}%, var(--color-background))`,
          tokens,
        );
        const ratio = contrast(color(ink, tokens), tint);
        return ratio < TEXT ? [`${ink} on ${base}/${percent}: ${ratio.toFixed(2)}:1`] : [];
      });

      expect([...onCanvas, ...onTint]).toEqual([]);
    });
  });
});

// Category colours (actors, file kinds, owners, channel types) sit next to
// state lamps, so they never borrow the green, mustard or red that mean state.
// Each holds 3:1 on its theme's canvas; on the cream canvas they are muted.
const DATA_TOKENS = Array.from({ length: 8 }, (_, index) => `data-${index + 1}`);
const STATE_HUE_TOKENS = ["live", "primary", "waiting", "failure"] as const;
const MIN_HUE_DISTANCE_FROM_STATE = 35;
const NEUTRAL_MAX_CHROMA = 0.04;
const MIN_CATEGORY_DISTANCE = 0.06;
const LIGHT_MAX_CATEGORY_CHROMA = 0.07;

function chromaAndHue([, a, b]: [number, number, number]) {
  return { chroma: Math.hypot(a, b), hue: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

function hueDistance(x: number, y: number) {
  const gap = Math.abs(x - y) % 360;
  return Math.min(gap, 360 - gap);
}

describe("theme tokens: category colours stay off the state hues", () => {
  it.each(THEMES)("keeps every data colour away from state and legible on the %s canvas", (_theme, tokens) => {
    const stateHues = STATE_HUE_TOKENS.map((token) => [token, chromaAndHue(color(token, tokens)).hue] as const);
    const problems = DATA_TOKENS.flatMap((token) => {
      const { chroma, hue } = chromaAndHue(color(token, tokens));
      const onState =
        chroma <= NEUTRAL_MAX_CHROMA
          ? []
          : stateHues
              .filter(([, stateHue]) => hueDistance(hue, stateHue) < MIN_HUE_DISTANCE_FROM_STATE)
              .map(([state]) => `${token} (hue ${hue.toFixed(1)}) sits on ${state}`);
      const ratio = ratioOf(token, "background", tokens);
      return [...onState, ...(ratio < NON_TEXT ? [`${token} is ${ratio.toFixed(2)}:1 on the canvas`] : [])];
    });

    expect(problems).toEqual([]);
  });

  it("keeps the light category colours muted on the cream canvas", () => {
    const loud = DATA_TOKENS.flatMap((token) => {
      const { chroma } = chromaAndHue(color(token, LIGHT_BLOCK));
      return chroma > LIGHT_MAX_CATEGORY_CHROMA ? [`${token}: chroma ${chroma.toFixed(3)}`] : [];
    });

    expect(loud).toEqual([]);
  });

  it("keeps the eight category colours distinct from one another", () => {
    const labs = DATA_TOKENS.map((token) => [token, color(token, LIGHT_BLOCK)] as const);
    const tooClose = labs.flatMap(([token, lab], index) =>
      labs.slice(index + 1).flatMap(([other, otherLab]) => {
        const distance = Math.hypot(...lab.map((channel, axis) => channel - otherLab[axis]!));
        return distance < MIN_CATEGORY_DISTANCE ? [`${token} / ${other}: ${distance.toFixed(3)}`] : [];
      }),
    );

    expect(tooClose).toEqual([]);
  });
});

// Coding agents keep the hue the Companion desktop app gives them: an agent's
// colour is its identity, always beside its name or mark and never a state,
// so the state-hue rule above does not apply. Each has its own value per
// theme, decoupled from data-*, and holds 3:1 wherever it is drawn.
const AGENT_HUES = {
  "agent-claude": 38.8,
  "agent-codex": 255.6,
  "agent-pi": 300.4,
  "agent-other": 134.6,
} as const;
const AGENT_HUE_TOLERANCE = 12;
const AGENT_SURFACES = ["background", "card", "popover"] as const;

describe("theme tokens: coding agents keep their Companion colours", () => {
  it.each(THEMES)("draws every agent colour at 3:1 on the %s surfaces, in its Companion hue", (_theme, tokens) => {
    const problems = Object.entries(AGENT_HUES).flatMap(([token, companionHue]) => {
      const lab = color(token, tokens);
      const { hue } = chromaAndHue(lab);
      const drift = hueDistance(hue, companionHue) > AGENT_HUE_TOLERANCE
        ? [`${token} hue ${hue.toFixed(1)}, Companion gives ${companionHue}`]
        : [];
      const faint = AGENT_SURFACES.flatMap((surface) => {
        const ratio = ratioOf(token, surface, tokens);
        return ratio < NON_TEXT ? [`${token} is ${ratio.toFixed(2)}:1 on ${surface}`] : [];
      });
      return [...drift, ...faint];
    });

    expect(problems).toEqual([]);
  });

  it("keeps Claude in the orange family in both themes", () => {
    for (const [, tokens] of THEMES) {
      const { hue, chroma } = chromaAndHue(color("agent-claude", tokens));
      expect(hue).toBeGreaterThanOrEqual(30);
      expect(hue).toBeLessThanOrEqual(65);
      expect(chroma).toBeGreaterThan(0.08);
    }
  });

  it("gives each agent its own value, so moving the data palette never moves an agent", () => {
    const blocks = [LIGHT_BLOCK, DARK_ATTRIBUTE_BLOCK];
    const borrowed = Object.keys(AGENT_HUES).flatMap((token) =>
      blocks.flatMap((block, index) => {
        const value = block[`--color-${token}`];
        return value === undefined || /var\(/.test(value)
          ? [`${token} in ${index === 0 ? "light" : "dark"}: ${value ?? "missing"}`]
          : [];
      }),
    );

    expect(borrowed).toEqual([]);
  });
});

describe("theme tokens: complete and consistent", () => {
  it("gives the two dark blocks the same tokens and values", () => {
    expect(DARK_SYSTEM_BLOCK).toEqual(DARK_ATTRIBUTE_BLOCK);
  });

  it.each(THEMES)("resolves every shared colour token in the %s theme", (_theme, tokens) => {
    const unresolved = SHARED_COLOR_TOKENS.flatMap((token) => {
      try {
        color(token, tokens);
        return [];
      } catch (error) {
        return [`${token}: ${(error as Error).message}`];
      }
    });

    expect(unresolved).toEqual([]);
  });

  it("gives every literal light colour a dark value, so no light value leaks into dark", () => {
    const leaking = Object.entries(LIGHT_BLOCK)
      .filter(([name, value]) => name.startsWith("--color-") && LITERAL_COLOR.test(value))
      .filter(([name]) => !THEME_INDEPENDENT.test(name))
      .map(([name]) => name)
      .filter((name) => !(name in DARK_ATTRIBUTE_BLOCK));

    expect(leaking).toEqual([]);
  });

  // The comps' type scale by role, in pixels at the 14px root: size / line height.
  it.each([
    ["xs", 12, 16],
    ["fine", 12, 16],
    ["figure", 12.5, 18],
    ["small", 13, 18],
    ["body", 14, 20],
    ["row", 14.5, 19],
    ["lead", 15, 24],
    ["section", 18, 24],
    ["title", 28, 34],
    ["prose", 17.5, 27],
  ] as const)("computes text-%s to %spx on a %spx line", (step, sizePx, lineHeightPx) => {
    const size = LIGHT_BLOCK[`--text-${step}`];
    const lineHeight = LIGHT_BLOCK[`--text-${step}--line-height`];
    expect(size, `--text-${step}`).toMatch(/^[\d.]+rem$/);
    expect(lineHeight, `--text-${step}--line-height`).toMatch(/^[\d.]+$/);

    const computedSize = parseFloat(size!) * ROOT_FONT_PX;
    expect(computedSize).toBeCloseTo(sizePx, 1);
    expect(computedSize * parseFloat(lineHeight!)).toBeCloseTo(lineHeightPx, 0);
  });

  it.each([
    ["--sidebar-width", 244],
    ["--topbar-height", 56],
    ["--control-height-sm", 30],
    ["--control-height-md", 36],
    ["--control-height-lg", 40],
  ] as const)("sizes %s at %spx at the 14px root", (token, pixels) => {
    expect(parseFloat(SHELL_BLOCK[token]!) * ROOT_FONT_PX).toBeCloseTo(pixels, 1);
  });

  it("names the prose and data voices once, as tokens, with their self-hosted faces", () => {
    expect(LIGHT_BLOCK["--font-prose"]).toMatch(/^"Newsreader Variable"/);
    expect(LIGHT_BLOCK["--font-data"]).toMatch(/^"B612 Mono"/);
    expect(INDEX_CSS).toMatch(/@import "@fontsource-variable\/newsreader\/[\w-]+\.css";/);
    expect(INDEX_CSS).toMatch(/@import "@fontsource\/b612-mono\/[\w-]+\.css";/);
  });

  it("leaves the prose face switchable from one token: nothing else names Newsreader", () => {
    const sourceRoot = resolve(__dirname, "../../..");
    const indexCss = resolve(sourceRoot, "index.css");
    const thisFile = resolve(__filename);
    const hardcoding: string[] = [];
    const walk = (directory: string) => {
      for (const entry of readdirSync(directory)) {
        const path = join(directory, entry);
        if (statSync(path).isDirectory()) {
          walk(path);
        } else if (/\.(tsx?|css)$/.test(entry) && path !== indexCss && path !== thisFile) {
          if (/newsreader/i.test(readFileSync(path, "utf8"))) hardcoding.push(path);
        }
      }
    };
    walk(sourceRoot);

    expect(hardcoding).toEqual([]);
  });

  it("keeps letter-spacing at or above the -0.04em tracking floor", () => {
    const tighter = [...css.matchAll(/letter-spacing:\s*(-[\d.]+)em/g)]
      .map((match) => parseFloat(match[1]!))
      .filter((em) => em < -0.04);

    expect(tighter).toEqual([]);
  });

  it("paints no decorative layer behind the page", () => {
    expect(css).not.toMatch(/body::(before|after)/);
  });
});
