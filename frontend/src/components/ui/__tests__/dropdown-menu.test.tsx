// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { fireEvent } from "@testing-library/react";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../dropdown-menu";

// The WAI-ARIA menu button pattern, as every menu in the app gets it from this
// one primitive. Strings are fixtures: the primitive renders what it is given.

type Choice = "rename" | "duplicate" | "archive" | "delete";

function ActionsMenu({
  onChoose = () => {},
  disableFirst = false,
}: {
  onChoose?: (choice: Choice) => void;
  disableFirst?: boolean;
}) {
  return (
    <>
      <button type="button">Before</button>
      <DropdownMenu>
        <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>Card</DropdownMenuLabel>
          <DropdownMenuItem
            aria-disabled={disableFirst || undefined}
            onClick={() => {
              if (!disableFirst) onChoose("rename");
            }}
          >
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onChoose("duplicate")}>
            Duplicate
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => onChoose("archive")}>
            Archive
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onChoose("delete")}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <button type="button">After</button>
    </>
  );
}

function trigger() {
  return screen.getByRole("button", { name: "Actions" });
}

function menu() {
  return screen.getByRole("menu", { name: "Actions" });
}

function items() {
  return within(menu()).getAllByRole("menuitem");
}

function item(name: string) {
  return within(menu()).getByRole("menuitem", { name });
}

function tabbableItems() {
  return items().filter((element) => element.tabIndex === 0);
}

async function openWithKeyboard(key: string) {
  const user = userEvent.setup();
  trigger().focus();
  await user.keyboard(key);
  return user;
}

describe("DropdownMenu trigger", () => {
  it("announces that it opens a menu and whether it is open", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ActionsMenu />);

    expect(trigger()).toHaveAttribute("aria-haspopup", "menu");
    expect(trigger()).toHaveAttribute("aria-expanded", "false");

    await user.click(trigger());

    expect(trigger()).toHaveAttribute("aria-expanded", "true");
  });

  it("opens a menu labelled by its trigger", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ActionsMenu />);

    await user.click(trigger());

    expect(menu()).toBeInTheDocument();
    expect(items().map((element) => element.textContent)).toEqual([
      "Rename",
      "Duplicate",
      "Archive",
      "Delete",
    ]);
  });
});

describe("DropdownMenu opening moves focus into the menu", () => {
  it("focuses the first item when opened by click", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ActionsMenu />);

    await user.click(trigger());

    expect(item("Rename")).toHaveFocus();
  });

  it.each([
    ["Enter", "{Enter}"],
    ["Space", " "],
    ["ArrowDown", "{ArrowDown}"],
  ])("focuses the first item when opened with %s", async (_name, key) => {
    renderWithProviders(<ActionsMenu />);

    await openWithKeyboard(key);

    expect(menu()).toBeInTheDocument();
    expect(item("Rename")).toHaveFocus();
  });

  it("focuses the last item when opened with ArrowUp", async () => {
    renderWithProviders(<ActionsMenu />);

    await openWithKeyboard("{ArrowUp}");

    expect(item("Delete")).toHaveFocus();
  });

  it("skips a disabled first item", async () => {
    renderWithProviders(<ActionsMenu disableFirst />);

    await openWithKeyboard("{ArrowDown}");

    expect(item("Duplicate")).toHaveFocus();
  });
});

describe("DropdownMenu roving focus", () => {
  it("leaves exactly one item in the tab order: the active one", async () => {
    renderWithProviders(<ActionsMenu />);
    const user = await openWithKeyboard("{ArrowDown}");

    expect(tabbableItems()).toEqual([item("Rename")]);

    await user.keyboard("{ArrowDown}");

    expect(tabbableItems()).toEqual([item("Duplicate")]);
  });

  it("moves down and up through the items, past labels and separators", async () => {
    renderWithProviders(<ActionsMenu />);
    const user = await openWithKeyboard("{ArrowDown}");

    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(item("Archive")).toHaveFocus();

    await user.keyboard("{ArrowUp}");
    expect(item("Duplicate")).toHaveFocus();
  });

  it("wraps from the last item to the first and back", async () => {
    renderWithProviders(<ActionsMenu />);
    const user = await openWithKeyboard("{ArrowUp}");

    await user.keyboard("{ArrowDown}");
    expect(item("Rename")).toHaveFocus();

    await user.keyboard("{ArrowUp}");
    expect(item("Delete")).toHaveFocus();
  });

  it("jumps to the first and last item with Home and End", async () => {
    renderWithProviders(<ActionsMenu />);
    const user = await openWithKeyboard("{ArrowDown}");

    await user.keyboard("{End}");
    expect(item("Delete")).toHaveFocus();

    await user.keyboard("{Home}");
    expect(item("Rename")).toHaveFocus();
  });

  it("moves to the next item starting with a typed character", async () => {
    renderWithProviders(<ActionsMenu />);
    const user = await openWithKeyboard("{ArrowDown}");

    await user.keyboard("a");
    expect(item("Archive")).toHaveFocus();
  });

  it("matches the typed character without regard to case, searching onward from the active item", async () => {
    renderWithProviders(<ActionsMenu />);
    const user = await openWithKeyboard("{ArrowDown}");

    await user.keyboard("D");
    expect(item("Duplicate")).toHaveFocus();
  });

  it("wraps the character search past the last item", async () => {
    renderWithProviders(<ActionsMenu />);
    const user = await openWithKeyboard("{ArrowUp}");

    await user.keyboard("r");
    expect(item("Rename")).toHaveFocus();
  });

  it("matches a typed character on an item's textValue, past text only a screen reader hears", async () => {
    // The People menu marks agents with a visually hidden "Agent " prefix;
    // typing "r" must still reach "runner-atlas".
    const user = userEvent.setup();
    renderWithProviders(
      <DropdownMenu>
        <DropdownMenuTrigger>People</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Carla</DropdownMenuItem>
          <DropdownMenuItem textValue="runner-atlas">
            <span className="sr-only">Agent </span>runner-atlas
          </DropdownMenuItem>
          <DropdownMenuItem>Tomás</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    await user.click(screen.getByRole("button", { name: "People" }));

    await user.keyboard("r");
    expect(screen.getByRole("menuitem", { name: /runner-atlas/ })).toHaveFocus();

    await user.keyboard("t");
    expect(screen.getByRole("menuitem", { name: "Tomás" })).toHaveFocus();
  });

  it("owns the tab order even when an item asks to be tabbable itself", async () => {
    // Several callers hand their items tabIndex={0}; the menu still keeps a
    // single stop.
    const user = userEvent.setup();
    renderWithProviders(
      <DropdownMenu>
        <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem tabIndex={0}>Rename</DropdownMenuItem>
          <DropdownMenuItem tabIndex={0}>Duplicate</DropdownMenuItem>
          <DropdownMenuItem tabIndex={0}>Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    await user.click(trigger());

    expect(tabbableItems()).toEqual([item("Rename")]);
  });
});

describe("DropdownMenu activation from the keyboard", () => {
  it.each([
    ["Enter", "{Enter}"],
    ["Space", " "],
  ])("runs a plain item with %s and closes the menu", async (_name, key) => {
    const onChoose = vi.fn();
    renderWithProviders(<ActionsMenu onChoose={onChoose} />);
    const user = await openWithKeyboard("{ArrowDown}");

    await user.keyboard("{ArrowDown}");
    await user.keyboard(key);

    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose).toHaveBeenCalledWith("duplicate");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    expect(trigger()).toHaveFocus();
  });

  it.each([
    ["Enter", "{Enter}"],
    ["Space", " "],
  ])("toggles a checkbox item with %s and keeps the menu open on it", async (_name, key) => {
    const onToggle = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <DropdownMenu>
        <DropdownMenuTrigger>Columns</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            role="menuitemcheckbox"
            aria-checked={false}
            closeOnClick={false}
            onClick={() => onToggle("title")}
          >
            Title
          </DropdownMenuItem>
          <DropdownMenuItem
            role="menuitemcheckbox"
            aria-checked={true}
            closeOnClick={false}
            onClick={() => onToggle("owner")}
          >
            Owner
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    screen.getByRole("button", { name: "Columns" }).focus();
    await user.keyboard("{ArrowDown}{ArrowDown}");

    await user.keyboard(key);

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledWith("owner");
    const menuElement = screen.getByRole("menu", { name: "Columns" });
    expect(
      within(menuElement).getByRole("menuitemcheckbox", { name: "Owner" }),
    ).toHaveFocus();
  });

  it("navigates checkbox and radio items like plain ones", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <DropdownMenu>
        <DropdownMenuTrigger>View</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem role="menuitemradio" aria-checked={true}>
            Newest first
          </DropdownMenuItem>
          <DropdownMenuItem role="menuitemradio" aria-checked={false}>
            Oldest first
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem role="menuitemcheckbox" aria-checked={false} closeOnClick={false}>
            Show archived
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    screen.getByRole("button", { name: "View" }).focus();

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitemradio", { name: "Newest first" })).toHaveFocus();

    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(screen.getByRole("menuitemcheckbox", { name: "Show archived" })).toHaveFocus();

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitemradio", { name: "Newest first" })).toHaveFocus();
  });

  it("activates once when the item's own key handler already took Enter", async () => {
    // Callers that predate keyboard support handle Enter and Space themselves
    // and mark the event handled; the menu must not run the item a second time.
    const onSelect = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <DropdownMenu>
        <DropdownMenuTrigger>Device</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            onClick={onSelect}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect();
              }
            }}
          >
            Rename
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    screen.getByRole("button", { name: "Device" }).focus();

    await user.keyboard("{ArrowDown}{Enter}");

    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("still runs an item on click and closes", async () => {
    // Guard: every current caller relies on it.
    const onChoose = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<ActionsMenu onChoose={onChoose} />);

    await user.click(trigger());
    await user.click(screen.getByRole("menuitem", { name: "Archive" }));

    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose).toHaveBeenCalledWith("archive");
    expect(screen.queryByRole("menuitem")).toBeNull();
  });

  it("leaves focus off the trigger after a choice made with the pointer", async () => {
    // A Kanban card shows its menu button on hover or while focus is inside;
    // pulling focus back to it would keep it showing after the pointer left.
    const user = userEvent.setup();
    renderWithProviders(<ActionsMenu />);

    await user.click(trigger());
    await user.click(screen.getByRole("menuitem", { name: "Archive" }));

    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger()).not.toHaveFocus();
  });

  it("hands focus back to the trigger when an item that handles its own Enter runs", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <DropdownMenu>
        <DropdownMenuTrigger>Device</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
          >
            Rename
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    screen.getByRole("button", { name: "Device" }).focus();

    await user.keyboard("{ArrowDown}{Enter}");

    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("button", { name: "Device" })).toHaveFocus();
  });
});

describe("DropdownMenu closing", () => {
  it("closes on Escape and hands focus back to the trigger", async () => {
    renderWithProviders(<ActionsMenu />);
    const user = await openWithKeyboard("{ArrowDown}");
    await user.keyboard("{ArrowDown}");
    expect(item("Duplicate")).toHaveFocus();

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
  });

  it("closes on Escape inside a wrapper that stops key events from bubbling", async () => {
    // KanbanTableView's row menu sits in a div that stops every keydown so the
    // row does not open behind it; Escape must not depend on reaching the
    // document.
    const user = userEvent.setup();
    renderWithProviders(
      <div onKeyDown={(event) => event.stopPropagation()}>
        <ActionsMenu />
      </div>,
    );
    trigger().focus();
    await user.keyboard("{ArrowDown}");
    expect(item("Rename")).toHaveFocus();

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it("closes on Tab and lets focus move on past the trigger", async () => {
    renderWithProviders(<ActionsMenu />);
    const user = await openWithKeyboard("{ArrowDown}");
    expect(item("Rename")).toHaveFocus();

    await user.tab();

    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
  });

  it("closes on a click outside without pulling focus back to the trigger", async () => {
    // Guard: true before keyboard support; returning focus on every close
    // would break it.
    const user = userEvent.setup();
    renderWithProviders(<ActionsMenu />);
    await user.click(trigger());

    await user.click(screen.getByRole("button", { name: "After" }));

    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
  });
});

describe("DropdownMenu with a text field inside", () => {
  it("leaves typing in the field alone: no character search, no activation", async () => {
    // Guard: the filter box of FilterMultiSelect lives inside the menu.
    const onChoose = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <DropdownMenu>
        <DropdownMenuTrigger>Labels</DropdownMenuTrigger>
        <DropdownMenuContent>
          <input aria-label="Filter labels" />
          <DropdownMenuItem closeOnClick={false} onClick={() => onChoose("api")}>
            api
          </DropdownMenuItem>
          <DropdownMenuItem closeOnClick={false} onClick={() => onChoose("app")}>
            app shell
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    await user.click(screen.getByRole("button", { name: "Labels" }));

    await user.type(screen.getByRole("textbox", { name: "Filter labels" }), "app shell");

    expect(screen.getByRole("textbox", { name: "Filter labels" })).toHaveValue("app shell");
    expect(screen.getByRole("textbox", { name: "Filter labels" })).toHaveFocus();
    expect(onChoose).not.toHaveBeenCalled();
    expect(screen.getByRole("menuitem", { name: "api" })).toBeInTheDocument();
  });

  function LabelsMenu() {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger>Labels</DropdownMenuTrigger>
        <DropdownMenuContent>
          <input aria-label="Filter labels" />
          <DropdownMenuItem closeOnClick={false}>api</DropdownMenuItem>
          <DropdownMenuItem closeOnClick={false}>app shell</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  function field() {
    return screen.getByRole("textbox", { name: "Filter labels" });
  }

  it.each([
    ["a click", null],
    ["Enter", "{Enter}"],
    ["ArrowUp", "{ArrowUp}"],
  ])("puts focus in the field when opened with %s", async (_how, key) => {
    const user = userEvent.setup();
    renderWithProviders(<LabelsMenu />);
    const labels = screen.getByRole("button", { name: "Labels" });

    if (key === null) {
      await user.click(labels);
    } else {
      labels.focus();
      await user.keyboard(key);
    }

    expect(field()).toHaveFocus();
  });

  it("goes from the field to the first item with ArrowDown and back with ArrowUp", async () => {
    const user = userEvent.setup();
    renderWithProviders(<LabelsMenu />);
    await user.click(screen.getByRole("button", { name: "Labels" }));

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "api" })).toHaveFocus();

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "app shell" })).toHaveFocus();

    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(field()).toHaveFocus();
  });
});

describe("DropdownMenu focus never scrolls the page", () => {
  it("moves focus with preventScroll, since the menu is placed after it first takes focus", () => {
    const focusCalls = vi.spyOn(HTMLElement.prototype, "focus");
    const onChoose = vi.fn();
    renderWithProviders(<ActionsMenu onChoose={onChoose} />);
    const press = (key: string, options: { shiftKey?: boolean } = {}) =>
      fireEvent.keyDown(document.activeElement!, { key, ...options });

    // fireEvent moves no focus of its own, so every call below is the menu's.
    fireEvent.click(trigger());
    press("ArrowDown");
    press("End");
    press("Home");
    press("a");
    press("Escape");
    press("ArrowUp");
    press("Tab", { shiftKey: true });
    press("ArrowDown");
    press("Enter");

    expect(onChoose).toHaveBeenCalledWith("rename");
    expect(focusCalls.mock.calls.length).toBeGreaterThanOrEqual(10);
    expect(
      focusCalls.mock.calls.filter(([options]) => options?.preventScroll !== true),
    ).toEqual([]);
    focusCalls.mockRestore();
  });
});

describe("DropdownMenu semantics", () => {
  const MENU_CHILD_ROLES = [
    "menuitem",
    "menuitemcheckbox",
    "menuitemradio",
    "group",
    "separator",
    "presentation",
    "none",
  ];

  it("exposes separators as separators and labels as no item at all", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ActionsMenu />);

    await user.click(trigger());

    expect(within(menu()).getAllByRole("separator")).toHaveLength(1);
    expect(screen.getByText("Card")).toHaveAttribute("role", "presentation");
    expect(
      Array.from(menu().children).map((child) => child.getAttribute("role")),
    ).toSatisfy((roles: (string | null)[]) =>
      roles.every((role) => role !== null && MENU_CHILD_ROLES.includes(role)),
    );
  });

  it("lets a label name a group of items", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <DropdownMenu>
        <DropdownMenuTrigger>Account</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel id="signed-in-as">Ada Lovelace</DropdownMenuLabel>
          <div role="group" aria-labelledby="signed-in-as">
            <DropdownMenuItem>API keys</DropdownMenuItem>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    await user.click(screen.getByRole("button", { name: "Account" }));

    expect(
      within(screen.getByRole("group", { name: "Ada Lovelace" })).getByRole("menuitem", {
        name: "API keys",
      }),
    ).toHaveFocus();
  });
});
