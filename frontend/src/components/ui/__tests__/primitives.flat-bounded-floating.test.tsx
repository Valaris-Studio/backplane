// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubReducedMotion } from "@/test/test-utils";
import { Button } from "../button";
import { Card, CardTitle } from "../card";
import { Checkbox } from "../checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../dropdown-menu";
import { Input } from "../input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select";
import { Separator } from "../separator";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "../sheet";
import { Textarea } from "../textarea";
import { TitleInput } from "../title-input";
import { Toggle } from "../toggle";
import { Tooltip, TooltipContent, TooltipTrigger } from "../tooltip";

// jsdom computes no styles from Tailwind classes, so these read the classes
// each primitive puts on its element: the strongest signal available here for
// the three rules the redesign sets. Flat things stay flat; controls are
// bounded at 3:1 with a visible focus ring; only floating things are lifted,
// with an offset shadow and no decorative blur.

const LIFT_OR_DECORATION = /\bshadow-(?!none)|gradient|backdrop-blur|hover:-translate|\bglow/;
const DECORATIVE_BLUR = /backdrop-blur/;

beforeEach(() => stubReducedMotion(true));
afterEach(() => {
  cleanup();
  stubReducedMotion(false);
});

describe("flat by default", () => {
  it("draws a card as a flat surface on a fine rule", () => {
    render(<Card data-testid="card"><CardTitle>Title</CardTitle></Card>);
    const card = screen.getByTestId("card");

    expect(card.className).not.toMatch(LIFT_OR_DECORATION);
    expect(card).toHaveClass("border-border", "bg-card");
  });

  it("sets a card title in the display face", () => {
    render(<CardTitle>Runners</CardTitle>);
    expect(screen.getByText("Runners")).toHaveClass("font-display", "font-semibold");
  });

  it("draws a separator as a plain fine rule", () => {
    render(<Separator data-testid="rule" />);
    expect(screen.getByTestId("rule")).toHaveClass("bg-border");
    expect(screen.getByTestId("rule").className).not.toMatch(/gradient/);
  });

  it.each(["default", "outline", "secondary", "destructive", "surface"] as const)(
    "never lifts a %s button off the page",
    (variant) => {
      render(<Button variant={variant}>Act</Button>);
      expect(screen.getByRole("button", { name: "Act" }).className).not.toMatch(LIFT_OR_DECORATION);
    },
  );
});

describe("controls bounded at 3:1 with a visible focus ring", () => {
  it("sizes a default button at 36px from the control-height token", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" })).toHaveClass("h-[var(--control-height-md)]");
  });

  it("grows every button, icon button and field to a 44px target on touch", () => {
    render(
      <>
        <Button>Save</Button>
        <Button size="sm">Small</Button>
        <Button size="icon" aria-label="More" />
        <Input aria-label="field" />
      </>,
    );

    for (const name of ["Save", "Small", "More"]) {
      expect(screen.getByRole("button", { name })).toHaveClass("pointer-coarse:min-h-[44px]");
    }
    expect(screen.getByRole("button", { name: "More" })).toHaveClass("pointer-coarse:min-w-[44px]");
    expect(screen.getByLabelText("field")).toHaveClass("pointer-coarse:min-h-[44px]");
  });

  it("bounds the quiet button variants with the control boundary", () => {
    render(
      <>
        <Button variant="outline">Outline</Button>
        <Button variant="surface">Surface</Button>
      </>,
    );
    expect(screen.getByRole("button", { name: "Outline" })).toHaveClass("border-control");
    expect(screen.getByRole("button", { name: "Surface" })).toHaveClass("border-control");
  });

  it("paints a destructive button with the failure fill and its own ink", () => {
    render(<Button variant="destructive">Delete</Button>);
    expect(screen.getByRole("button", { name: "Delete" })).toHaveClass(
      "bg-destructive-fill",
      "text-failure-fill-foreground",
    );
  });

  it.each([
    ["input", () => <Input aria-label="field" />],
    ["textarea", () => <Textarea aria-label="field" />],
  ])("bounds a %s with the control boundary and rings it on focus", (_name, Field) => {
    render(<Field />);
    const field = screen.getByLabelText("field");

    expect(field).toHaveClass("border-control", "focus-visible:ring-2", "focus-visible:ring-ring");
    expect(field.className).not.toMatch(/text-\[0\.[0-7]\d*rem\]/);
  });

  it("bounds a select trigger the same way", () => {
    render(
      <Select value="a" onValueChange={() => {}}>
        <SelectTrigger aria-label="choice">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">A</SelectItem>
        </SelectContent>
      </Select>,
    );
    expect(screen.getByLabelText("choice")).toHaveClass("border-control", "focus-visible:ring-2");
  });

  it("bounds an unchecked checkbox at control contrast", () => {
    const { container } = render(<Checkbox checked={false} onCheckedChange={() => {}} label="Notify" />);
    expect(container.querySelector("input + span")).toHaveClass("border-control");
  });

  it("gives the always-editable title a visible keyboard focus indicator and a legible placeholder", () => {
    render(<TitleInput aria-label="title" placeholder="Untitled" />);
    const title = screen.getByLabelText("title");

    expect(title.className).toMatch(/focus-visible:(shadow|ring)-/);
    expect(title.className).not.toMatch(/placeholder:text-muted-foreground\/\d+/);
  });

  it("marks a pressed toggle by weight plus a boundary, not by fill alone", () => {
    render(<Toggle pressed aria-label="Bold">B</Toggle>);
    const toggle = screen.getByRole("button", { name: "Bold" });

    expect(toggle.className).toContain("data-[state=on]:font-bold");
    expect(toggle.className).toContain("data-[state=on]:ring-control");
  });
});

describe("floating things lift, nothing else blurs", () => {
  it("lifts an open dialog on the popover surface, over a veil with no blur", () => {
    render(
      <Dialog open onOpenChange={() => {}}>
        <DialogContent>
          <DialogTitle>Delete</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const dialog = screen.getByRole("dialog");

    expect(dialog).toHaveClass("shadow-float", "bg-popover");
    expect(dialog.className).not.toMatch(DECORATIVE_BLUR);
    expect(document.body.innerHTML).not.toMatch(DECORATIVE_BLUR);
  });

  it("anchors a side sheet to the viewport edge on the raised surface, lifted, with no blur", () => {
    render(
      <Sheet open onOpenChange={() => {}}>
        <SheetContent>
          <SheetTitle>Card</SheetTitle>
        </SheetContent>
      </Sheet>,
    );
    const sheet = screen.getByRole("dialog");

    expect(sheet).toHaveClass("shadow-float", "bg-card", "inset-y-0", "right-0");
    expect(document.body.innerHTML).not.toMatch(DECORATIVE_BLUR);
  });

  it("left-aligns a dialog's and a sheet's title and description at every width", () => {
    render(
      <>
        <DialogHeader data-testid="dialog-header">
          <span>Title</span>
        </DialogHeader>
        <SheetHeader data-testid="sheet-header">
          <span>Title</span>
        </SheetHeader>
      </>,
    );
    for (const id of ["dialog-header", "sheet-header"]) {
      const header = screen.getByTestId(id);
      expect(header).toHaveClass("text-left");
      expect(header.className).not.toMatch(/text-center/);
    }
  });

  it("lifts an open menu, names its groups in sentence case and bounds the focused item", () => {
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Sort</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>Sort by</DropdownMenuLabel>
          <DropdownMenuItem>Name</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem>Date</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    const menu = screen.getByRole("menu");

    expect(menu).toHaveClass("shadow-float", "bg-popover");
    expect(menu.className).not.toMatch(DECORATIVE_BLUR);
    expect(screen.getByText("Sort by").className).not.toMatch(/uppercase|tracking-\[/);
    expect(screen.getByRole("menuitem", { name: "Name" })).toHaveClass("focus-visible:ring-control");
    expect(screen.getByRole("separator")).toHaveClass("bg-border");
  });

  it("lifts an open tooltip with no blur and no pill shape", () => {
    render(
      <Tooltip>
        <TooltipTrigger>
          <button type="button">Help</button>
        </TooltipTrigger>
        <TooltipContent>tip text</TooltipContent>
      </Tooltip>,
    );
    fireEvent.mouseEnter(screen.getByRole("button", { name: "Help" }).closest("[data-tooltip-root]")!);
    const tip = screen.getByRole("tooltip");

    expect(tip).toHaveClass("shadow-float");
    expect(tip.className).not.toMatch(/backdrop-blur|rounded-full/);
  });
});
