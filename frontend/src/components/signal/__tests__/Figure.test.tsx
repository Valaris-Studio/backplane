// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import i18n from "@/i18n/config";
import { Figure } from "@/components/signal";

function faceOf(text: string) {
  const figure = screen.getByText(text);
  return {
    face: figure.getAttribute("data-figure-face"),
    data: figure.classList.contains("font-data"),
    ui: figure.classList.contains("font-sans") && figure.classList.contains("tabular-nums"),
  };
}

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage("en");
});

describe("Figure chooses its face", () => {
  it.each(["2124", "50+", "0", "-3", "99%", "c46017fb", "SKF-0", "#535", "v0.1.4", "10.0.0.1", "45s"])(
    "keeps the integer, id or machine value %s in the data face",
    (value) => {
      render(<Figure>{value}</Figure>);

      expect(faceOf(value)).toEqual({ face: "data", data: true, ui: false });
    },
  );

  it("keeps an integer number in the data face", () => {
    render(<Figure>{2124}</Figure>);

    expect(faceOf("2124")).toEqual({ face: "data", data: true, ui: false });
  });

  it.each([
    ["Spanish decimal", "0,71"],
    ["English decimal", "0.71"],
    ["Portuguese decimal", "3,5"],
    ["Spanish currency", "0,71 US$"],
    ["English currency", "$0.71"],
    ["Portuguese currency", "US$ 0,71"],
    ["Spanish four-decimal cost", "0,0000 US$"],
    ["English four-decimal cost", "$0.1169"],
    ["Portuguese four-decimal cost", "US$ 0,1169"],
    ["Brazilian real", "R$ 12"],
    ["euro", "12 €"],
    ["byte size", "67 B"],
    ["decimal size", "1,2 MB"],
    ["unit after a space", "12 ms"],
    ["decimal seconds", "45,0s"],
    ["compound duration", "12m 47s"],
  ])("sets the %s %s in the UI face with tabular numerals", (_case, value) => {
    render(<Figure>{value}</Figure>);

    expect(faceOf(value)).toEqual({ face: "ui", data: false, ui: true });
  });

  it.each([
    ["es", "0,71"],
    ["en", "0.71"],
    ["pt-BR", "0,71"],
  ])("formats a decimal number in %s without grouping and sets it in the UI face", async (language, expected) => {
    await i18n.changeLanguage(language);
    render(<Figure>{0.71}</Figure>);

    expect(faceOf(expected)).toEqual({ face: "ui", data: false, ui: true });
  });

  it("keeps a decimal value as one run of text, with nothing inserted after the separator", () => {
    render(<Figure>0,0000 US$</Figure>);

    const figure = screen.getByText("0,0000 US$");
    expect(figure.childNodes).toHaveLength(1);
    expect(figure.className).not.toMatch(/tracking|font-data/);
  });

  it("never groups thousands in a decimal number", async () => {
    await i18n.changeLanguage("es");
    render(<Figure>{12345.5}</Figure>);

    expect(screen.getByText("12345,5")).toHaveAttribute("data-figure-face", "ui");
  });

  it("removes the space a locale puts before a percent sign", () => {
    render(
      <>
        <Figure>{"66\u00a0%"}</Figure>
        <Figure>{"65,5 %"}</Figure>
      </>,
    );

    expect(faceOf("66%")).toEqual({ face: "data", data: true, ui: false });
    expect(faceOf("65,5%")).toEqual({ face: "ui", data: false, ui: true });
  });

  it("keeps the caller's size and color in either face, so mixed columns align", () => {
    render(
      <>
        <Figure className="text-figure text-foreground">2124</Figure>
        <Figure className="text-figure text-foreground">0,71 US$</Figure>
      </>,
    );

    expect(screen.getByText("2124")).toHaveClass("text-figure", "text-foreground");
    expect(screen.getByText("0,71 US$")).toHaveClass("text-figure", "text-foreground");
  });

  it("lets the caller name the face when the content does not say", () => {
    render(
      <>
        <Figure face="ui">17:08</Figure>
        <Figure face="data">1.5</Figure>
      </>,
    );

    expect(faceOf("17:08").face).toBe("ui");
    expect(faceOf("1.5").face).toBe("data");
  });
});
