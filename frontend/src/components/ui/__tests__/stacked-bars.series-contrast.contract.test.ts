// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// index.css promises that every chart series holds 3:1 against the card and
// the canvas
// (WCAG 1.4.11, non-text contrast) in both themes. This reads the tokens as
// written and does the colour maths here: oklch(), oklab(), #rrggbb, var() and
// color-mix(in oklab | in srgb, ...) are understood; anything else fails
// loudly rather than passing by accident. Out-of-gamut colours are clipped to
// sRGB, as browsers paint them today.

const CSS = readFileSync(resolve(__dirname, "../../../index.css"), "utf8");

const SERIES_IN_STACK_ORDER = [
  "--color-series-1",
  "--color-series-2",
  "--color-series-3",
  "--color-series-4",
  "--color-series-5",
  "--color-series-6",
  "--color-series-other",
] as const;
const CARD = "--color-card";
const CANVAS = "--color-background";
const MIN_CONTRAST = 3;
// Adjacent segments share an edge in the stack, so they must stay apart.
const MIN_ADJACENT_OKLAB_DISTANCE = 0.2;
// The same holds for the most common colour vision deficiencies, simulated
// with Machado, Oliveira and Fernandes (2009) at severity 1.0 on linear sRGB:
// neighbours stay clearly apart, and no two series become the same colour.
const COLOR_VISION_DEFICIENCIES: [string, number[][]][] = [
  [
    "deuteranopia",
    [
      [0.367322, 0.860646, -0.227968],
      [0.280085, 0.672501, 0.047413],
      [-0.01182, 0.04294, 0.968881],
    ],
  ],
  [
    "protanopia",
    [
      [0.152286, 1.052583, -0.204868],
      [0.114503, 0.786281, 0.099216],
      [-0.003882, -0.048116, 1.051998],
    ],
  ],
];
const MIN_SIMULATED_ADJACENT_DISTANCE = 0.1;
const MIN_SIMULATED_PAIR_DISTANCE = 0.06;
// Colour means state in this product: green is live and the primary action,
// mustard is waiting on you, red is failure. The series therefore follow the
// comps' own categorical family instead of the old warm/cool alternation that
// borrowed those three hues: a cool arc (blue, teal, indigo, violet) with ink
// ramps between them, and the catch-all as one more ink. Neighbours still stay
// apart through lightness, deeper and paler in turn, which is also what keeps
// them apart under deuteranopia and protanopia.
const SERIES_HUES: Record<string, number> = {
  "--color-series-1": 245,
  "--color-series-2": 198,
  "--color-series-3": 277,
  "--color-series-5": 312,
};
const INK_SERIES = ["--color-series-4", "--color-series-6", "--color-series-other"] as const;
const HUE_TOLERANCE_DEGREES = 15;
const NEUTRAL_MAX_CHROMA = 0.04;
const STATE_HUE_TOKENS = [
  "--color-live",
  "--color-primary",
  "--color-waiting",
  "--color-failure",
] as const;
const MIN_HUE_DISTANCE_FROM_STATE = 35;
// On the cream light canvas saturated cold colours were the only ones on the
// page: there the series stay muted and are told apart mainly by lightness.
const LIGHT_MAX_SERIES_CHROMA = 0.07;

type Lab = [number, number, number];
type Tokens = Record<string, string>;

function withoutComments(css: string) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function blockBody(css: string, opening: string) {
  const start = css.indexOf(opening);
  if (start === -1) throw new Error(`index.css has no block opening with ${opening}`);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < css.length; index++) {
    if (css[index] === "{") depth++;
    if (css[index] === "}" && --depth === 0) return css.slice(open + 1, index);
  }
  throw new Error(`Unbalanced block after ${opening}`);
}

function topLevelDeclarations(body: string): Tokens {
  let flat = "";
  let depth = 0;
  for (const char of body) {
    if (char === "{") depth++;
    else if (char === "}") depth--;
    else if (depth === 0) flat += char;
  }
  return Object.fromEntries(
    [...flat.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((match) => [
      match[1]!,
      match[2]!.trim(),
    ]),
  );
}

const css = withoutComments(CSS);
const LIGHT = topLevelDeclarations(blockBody(css, "@theme {"));
const DARK_BY_ATTRIBUTE = {
  ...LIGHT,
  ...topLevelDeclarations(blockBody(css, ':root[data-theme="dark"] {')),
};
const DARK_BY_SYSTEM = {
  ...LIGHT,
  ...topLevelDeclarations(blockBody(css, ':root:not([data-theme="light"]) {')),
};
const THEMES: [string, Tokens][] = [
  ["light", LIGHT],
  ["dark (data-theme)", DARK_BY_ATTRIBUTE],
  ["dark (system preference)", DARK_BY_SYSTEM],
];

function splitTopLevel(text: string, separator: string) {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === separator && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current.trim());
  return parts;
}

function numberOf(raw: string, percentScale = 1) {
  return raw.endsWith("%") ? (parseFloat(raw) / 100) * percentScale : parseFloat(raw);
}

function oklchToOklab(l: number, c: number, hDegrees: number): Lab {
  const h = (hDegrees * Math.PI) / 180;
  return [l, c * Math.cos(h), c * Math.sin(h)];
}

function oklabToLinearSrgb([l, a, b]: Lab): Lab {
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

function linearSrgbToOklab([r, g, b]: Lab): Lab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const toLinear = (encoded: number) =>
  encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
const toEncoded = (linear: number) =>
  linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;

function mixWeights(first: string | undefined, second: string | undefined) {
  const p1 = first === undefined ? undefined : parseFloat(first) / 100;
  const p2 = second === undefined ? undefined : parseFloat(second) / 100;
  const [w1, w2] =
    p1 === undefined && p2 === undefined
      ? [0.5, 0.5]
      : p1 === undefined
        ? [1 - p2!, p2!]
        : p2 === undefined
          ? [p1, 1 - p1]
          : [p1, p2];
  if (w1 + w2 < 0.999) {
    throw new Error("A color-mix that adds transparency is not a solid series colour");
  }
  return [w1 / (w1 + w2), w2 / (w1 + w2)] as const;
}

function resolveColor(value: string, tokens: Tokens, seen: string[] = []): Lab {
  const text = value.trim();
  const reference = text.match(/^var\(\s*(--[\w-]+)\s*\)$/);
  if (reference) {
    const name = reference[1]!;
    if (seen.includes(name)) throw new Error(`Circular var(${name})`);
    const next = tokens[name];
    if (next === undefined) throw new Error(`Undefined token ${name}`);
    return resolveColor(next, tokens, [...seen, name]);
  }
  const oklch = text.match(/^oklch\(\s*([\d.]+%?)\s+([\d.]+%?)\s+([\d.]+)(?:deg)?\s*(?:\/\s*([\d.]+%?))?\s*\)$/);
  if (oklch) {
    if (oklch[4] !== undefined && numberOf(oklch[4]) < 1) {
      throw new Error(`Translucent series colour: ${text}`);
    }
    return oklchToOklab(numberOf(oklch[1]!), numberOf(oklch[2]!, 0.4), parseFloat(oklch[3]!));
  }
  const oklab = text.match(/^oklab\(\s*([\d.]+%?)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\)$/);
  if (oklab) return [numberOf(oklab[1]!), parseFloat(oklab[2]!), parseFloat(oklab[3]!)];
  const hex = text.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (hex) {
    return linearSrgbToOklab(
      hex.slice(1, 4).map((channel) => toLinear(parseInt(channel!, 16) / 255)) as Lab,
    );
  }
  const mix = text.match(/^color-mix\(([\s\S]*)\)$/);
  if (mix) {
    const [space, first, second] = splitTopLevel(mix[1]!, ",");
    const stop = (part: string | undefined) => {
      const match = part?.match(/^([\s\S]*?)(?:\s+([\d.]+)%)?$/);
      if (!match) throw new Error(`Unreadable color-mix stop in ${text}`);
      return { color: resolveColor(match[1]!, tokens, seen), percent: match[2] };
    };
    const a = stop(first);
    const b = stop(second);
    const [wa, wb] = mixWeights(a.percent, b.percent);
    if (space === "in oklab") {
      return a.color.map((channel, index) => channel * wa + b.color[index]! * wb) as Lab;
    }
    if (space === "in srgb") {
      const encode = (lab: Lab) =>
        oklabToLinearSrgb(lab).map((channel) => toEncoded(Math.min(1, Math.max(0, channel))));
      const ea = encode(a.color);
      const eb = encode(b.color);
      return linearSrgbToOklab(
        ea.map((channel, index) => toLinear(channel * wa + eb[index]! * wb)) as Lab,
      );
    }
    throw new Error(`Unsupported color-mix space "${space}" in ${text}`);
  }
  throw new Error(`Unsupported colour syntax for this check: ${text}`);
}

function relativeLuminance(lab: Lab) {
  const [r, g, b] = oklabToLinearSrgb(lab).map((channel) =>
    Math.min(1, Math.max(0, channel)),
  );
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(one: Lab, other: Lab) {
  const [high, low] = [relativeLuminance(one), relativeLuminance(other)].sort(
    (x, y) => y - x,
  );
  return (high! + 0.05) / (low! + 0.05);
}

function chromaAndHue([, a, b]: Lab) {
  const hue = (Math.atan2(b, a) * 180) / Math.PI;
  return { chroma: Math.hypot(a, b), hue: (hue + 360) % 360 };
}

function simulate(lab: Lab, matrix: number[][]): Lab {
  const linear = oklabToLinearSrgb(lab).map((channel) => Math.min(1, Math.max(0, channel)));
  return linearSrgbToOklab(
    matrix.map((row) =>
      Math.min(1, Math.max(0, row.reduce((sum, weight, index) => sum + weight * linear[index]!, 0))),
    ) as Lab,
  );
}

function oklabDistance(one: Lab, other: Lab) {
  return Math.hypot(...one.map((channel, axis) => channel - other[axis]!));
}

function hueDistance(x: number, y: number) {
  const gap = Math.abs(x - y) % 360;
  return Math.min(gap, 360 - gap);
}

describe("chart series tokens: contrast against the card", () => {
  it("reads a known colour correctly, so the checks below mean something", () => {
    // Pure white against the darkest sRGB black is 21:1.
    expect(contrast(resolveColor("#ffffff", {}), resolveColor("#000000", {}))).toBeCloseTo(21, 1);
    // oklch(1 0 0) is white.
    expect(relativeLuminance(resolveColor("oklch(1 0 0)", {}))).toBeCloseTo(1, 3);
  });

  it("simulates colour vision deficiency the way the review measured it", () => {
    // The light palette before this check: its green and its red, 0.009
    // apart under deuteranopia, i.e. one colour.
    const [, deuteranopia] = COLOR_VISION_DEFICIENCIES[0]!;
    const green = resolveColor("oklch(0.60 0.15 145)", {});
    const red = resolveColor("oklch(0.58 0.20 19.8)", {});

    expect(oklabDistance(green, red)).toBeGreaterThan(0.2);
    expect(oklabDistance(simulate(green, deuteranopia), simulate(red, deuteranopia))).toBeCloseTo(
      0.009,
      3,
    );
  });

  describe.each(THEMES)("%s theme", (_theme, tokens) => {
    const card = resolveColor(`var(${CARD})`, tokens);

    it.each(SERIES_IN_STACK_ORDER)("%s holds at least 3:1 against the card", (token) => {
      const ratio = contrast(resolveColor(`var(${token})`, tokens), card);

      expect(
        ratio,
        `${token} is ${ratio.toFixed(2)}:1 against ${CARD}`,
      ).toBeGreaterThanOrEqual(MIN_CONTRAST);
    });

    // The trend charts sit on the page itself, not on a card.
    it.each(SERIES_IN_STACK_ORDER)("%s holds at least 3:1 against the canvas", (token) => {
      const ratio = contrast(
        resolveColor(`var(${token})`, tokens),
        resolveColor(`var(${CANVAS})`, tokens),
      );

      expect(
        ratio,
        `${token} is ${ratio.toFixed(2)}:1 against ${CANVAS}`,
      ).toBeGreaterThanOrEqual(MIN_CONTRAST);
    });

    it("keeps adjacent series apart", () => {
      const tooClose = SERIES_IN_STACK_ORDER.slice(1).flatMap((token, index) => {
        const below = SERIES_IN_STACK_ORDER[index]!;
        const distance = Math.hypot(
          ...resolveColor(`var(${token})`, tokens).map(
            (channel, axis) => channel - resolveColor(`var(${below})`, tokens)[axis]!,
          ),
        );
        return distance < MIN_ADJACENT_OKLAB_DISTANCE
          ? [`${below} / ${token}: ${distance.toFixed(3)}`]
          : [];
      });

      expect(tooClose).toEqual([]);
    });

    describe.each(COLOR_VISION_DEFICIENCIES)("under simulated %s", (_deficiency, matrix) => {
      const seen = SERIES_IN_STACK_ORDER.map((token) => [
        token,
        simulate(resolveColor(`var(${token})`, tokens), matrix),
      ] as const);

      it(`keeps adjacent series at least ${MIN_SIMULATED_ADJACENT_DISTANCE} apart`, () => {
        const tooClose = seen.slice(1).flatMap(([token, color], index) => {
          const [below, belowColor] = seen[index]!;
          const distance = oklabDistance(color, belowColor);
          return distance < MIN_SIMULATED_ADJACENT_DISTANCE
            ? [`${below} / ${token}: ${distance.toFixed(3)}`]
            : [];
        });

        expect(tooClose).toEqual([]);
      });

      it(`keeps every pair of series at least ${MIN_SIMULATED_PAIR_DISTANCE} apart`, () => {
        const tooClose = seen.flatMap(([token, color], index) =>
          seen.slice(index + 1).flatMap(([other, otherColor]) => {
            const distance = oklabDistance(color, otherColor);
            return distance < MIN_SIMULATED_PAIR_DISTANCE
              ? [`${token} / ${other}: ${distance.toFixed(3)}`]
              : [];
          }),
        );

        expect(tooClose).toEqual([]);
      });
    });

    it("keeps the categorical hues and the neutral ink ramps", () => {
      const drifted = Object.entries(SERIES_HUES).flatMap(([token, hue]) => {
        const actual = chromaAndHue(resolveColor(`var(${token})`, tokens)).hue;
        return hueDistance(actual, hue) > HUE_TOLERANCE_DEGREES
          ? [`${token}: hue ${actual.toFixed(1)}, expected about ${hue}`]
          : [];
      });
      const tinted = INK_SERIES.flatMap((token) => {
        const { chroma } = chromaAndHue(resolveColor(`var(${token})`, tokens));
        return chroma > NEUTRAL_MAX_CHROMA ? [`${token}: chroma ${chroma.toFixed(3)}`] : [];
      });

      expect(drifted).toEqual([]);
      expect(tinted).toEqual([]);
    });

    it("keeps every coloured series off the hues that mean state", () => {
      const stateHues = STATE_HUE_TOKENS.map(
        (token) => [token, chromaAndHue(resolveColor(`var(${token})`, tokens)).hue] as const,
      );
      const onStateHue = SERIES_IN_STACK_ORDER.flatMap((token) => {
        const { chroma, hue } = chromaAndHue(resolveColor(`var(${token})`, tokens));
        if (chroma <= NEUTRAL_MAX_CHROMA) return [];
        return stateHues
          .filter(([, stateHue]) => hueDistance(hue, stateHue) < MIN_HUE_DISTANCE_FROM_STATE)
          .map(([state, stateHue]) => `${token} (hue ${hue.toFixed(1)}) sits on ${state} (hue ${stateHue.toFixed(1)})`);
      });

      expect(onStateHue).toEqual([]);
    });
  });

  it("keeps every light series muted on the cream canvas", () => {
    const [, light] = THEMES[0]!;
    const loud = SERIES_IN_STACK_ORDER.flatMap((token) => {
      const { chroma } = chromaAndHue(resolveColor(`var(${token})`, light));
      return chroma > LIGHT_MAX_SERIES_CHROMA ? [`${token}: chroma ${chroma.toFixed(3)}`] : [];
    });

    expect(loud).toEqual([]);
  });

  it("gives the two dark blocks the same series and card values", () => {
    // Guard: the system-preference block mirrors the data-theme block.
    for (const token of [...SERIES_IN_STACK_ORDER, CARD, "--color-muted-foreground"]) {
      expect(DARK_BY_SYSTEM[token], token).toBe(DARK_BY_ATTRIBUTE[token]);
    }
  });
});
