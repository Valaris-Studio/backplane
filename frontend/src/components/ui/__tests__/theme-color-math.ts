// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Reads the theme tokens of index.css as written and does the colour maths
// here: oklch(), oklab(), #rrggbb, var() and color-mix(in oklab | in srgb, ...)
// are understood; anything else fails loudly rather than passing by accident.
// Out-of-gamut colours are clipped to sRGB, as browsers paint them today.

export type Lab = [number, number, number];
export type Tokens = Record<string, string>;

export const INDEX_CSS = readFileSync(resolve(__dirname, "../../../index.css"), "utf8");

export function withoutComments(css: string) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

export function blockBody(css: string, opening: string) {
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

export function topLevelDeclarations(body: string): Tokens {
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
      match[2]!.replace(/\s+/g, " ").trim(),
    ]),
  );
}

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
    throw new Error("A color-mix that adds transparency is not a solid colour");
  }
  return [w1 / (w1 + w2), w2 / (w1 + w2)] as const;
}

export function resolveColor(value: string, tokens: Tokens, seen: string[] = []): Lab {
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
      throw new Error(`Translucent colour: ${text}`);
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

export function relativeLuminance(lab: Lab) {
  const [r, g, b] = oklabToLinearSrgb(lab).map((channel) =>
    Math.min(1, Math.max(0, channel)),
  );
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function contrast(one: Lab, other: Lab) {
  const [high, low] = [relativeLuminance(one), relativeLuminance(other)].sort(
    (x, y) => y - x,
  );
  return (high! + 0.05) / (low! + 0.05);
}
