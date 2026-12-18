// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as React from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

// The WAI-ARIA menu button pattern: the trigger opens the menu and focus moves
// onto its items, which arrows, Home, End and typed characters move between.

type FocusEdge = "first" | "last";

interface DropdownMenuContextValue {
  open: boolean;
  openMenu: (edge: FocusEdge) => void;
  closeMenu: (options?: { focusTrigger?: boolean }) => void;
  /**
   * Closes after an item ran. A keyboard choice hands focus back to the
   * trigger unless the item moved it; a pointer choice leaves it, so a
   * trigger shown only on hover or focus can hide again.
   */
  closeAfterActivation: (byKeyboard: boolean) => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  contentRef: React.RefObject<HTMLDivElement | null>;
  openFocusEdge: React.RefObject<FocusEdge>;
  triggerId: string;
  menuId: string;
  /** The one item in the tab order (roving tabindex). */
  activeItemId: string | null;
  setActiveItemId: (itemId: string) => void;
}

const DropdownMenuContext = React.createContext<DropdownMenuContextValue>({
  open: false,
  openMenu: () => {},
  closeMenu: () => {},
  closeAfterActivation: () => {},
  triggerRef: { current: null },
  contentRef: { current: null },
  openFocusEdge: { current: "first" },
  triggerId: "",
  menuId: "",
  activeItemId: null,
  setActiveItemId: () => {},
});

const MENU_ITEM_SELECTOR =
  '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]';
const FIELD_SELECTOR = "input, textarea, select";
// On first open the menu takes focus before its position is applied, while it
// still sits at the page's top left: a scrolling focus would jump the page.
const WITHOUT_SCROLL: FocusOptions = { preventScroll: true };

function enabledItemsIn(menu: HTMLElement | null) {
  if (!menu) return [];
  return Array.from(menu.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR)).filter(
    (item) => item.getAttribute("aria-disabled") !== "true",
  );
}

function fieldIn(menu: HTMLElement | null) {
  return menu?.querySelector<HTMLElement>(FIELD_SELECTOR) ?? null;
}

function focusOnOpen(menu: HTMLElement | null, edge: FocusEdge) {
  const items = enabledItemsIn(menu);
  const item = edge === "first" ? items[0] : items.at(-1);
  // A field (a filter box) heads its menu, so typing starts there. A menu
  // with nothing to choose still takes focus, so Escape and Tab work.
  (fieldIn(menu) ?? item ?? menu)?.focus(WITHOUT_SCROLL);
}

function isTextField(element: HTMLElement) {
  return element.isContentEditable || element.matches(FIELD_SELECTOR);
}

function typeaheadText(item: HTMLElement) {
  return (item.dataset.textValue ?? item.textContent ?? "").trim().toLocaleLowerCase();
}

function isActivationKey(key: string) {
  return key === "Enter" || key === " ";
}

function isTypeaheadKey(event: React.KeyboardEvent) {
  return (
    event.key.length === 1 &&
    event.key !== " " &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey
  );
}

function stepIndex(key: string, current: number, count: number): number | null {
  switch (key) {
    case "ArrowDown":
      return current < 0 ? 0 : (current + 1) % count;
    case "ArrowUp":
      return current < 0 ? count - 1 : (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

function DropdownMenu({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const [activeItemId, setActiveItemId] = React.useState<string | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const openFocusEdge = React.useRef<FocusEdge>("first");
  const triggerId = React.useId();
  const menuId = React.useId();

  const closeMenu = React.useCallback(({ focusTrigger = false } = {}) => {
    setOpen(false);
    if (focusTrigger) triggerRef.current?.focus(WITHOUT_SCROLL);
  }, []);

  const context = React.useMemo<DropdownMenuContextValue>(
    () => ({
      open,
      openMenu: (edge) => {
        if (open) {
          focusOnOpen(contentRef.current, edge);
          return;
        }
        openFocusEdge.current = edge;
        setOpen(true);
      },
      closeMenu,
      closeAfterActivation: (byKeyboard) =>
        closeMenu({
          focusTrigger:
            byKeyboard && !!contentRef.current?.contains(document.activeElement),
        }),
      triggerRef,
      contentRef,
      openFocusEdge,
      triggerId,
      menuId,
      activeItemId,
      setActiveItemId,
    }),
    [open, closeMenu, activeItemId, triggerId, menuId],
  );

  return (
    <DropdownMenuContext.Provider value={context}>
      <div className="relative inline-block text-left">{children}</div>
    </DropdownMenuContext.Provider>
  );
}

// Always renders its own <button> — there is no asChild escape hatch, so
// callers style the trigger directly instead of wrapping another
// interactive element (which would nest <button><button>).
function DropdownMenuTrigger({
  children,
  className,
  onClick,
  onKeyDown,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { open, openMenu, closeMenu, triggerRef, triggerId, menuId } =
    React.useContext(DropdownMenuContext);
  return (
    <button
      ref={triggerRef}
      type="button"
      aria-haspopup="menu"
      {...props}
      id={triggerId}
      aria-expanded={open}
      aria-controls={open ? menuId : undefined}
      className={cn(
        "transition-[background-color,border-color,color,box-shadow] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        className,
      )}
      // Enter and Space arrive here as the button's own click.
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        if (open) closeMenu();
        else openMenu("first");
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        openMenu(event.key === "ArrowDown" ? "first" : "last");
      }}
    >
      {children}
    </button>
  );
}

const VIEWPORT_MARGIN = 8;

// The requested alignment when it fits; otherwise the other one; otherwise
// pinned to the margin, so a menu never opens past either edge of the window.
function horizontalPlacement(trigger: DOMRect, menuWidth: number, align: "start" | "end") {
  const maxLeft = window.innerWidth - VIEWPORT_MARGIN - menuWidth;
  const fits = (left: number) => left >= VIEWPORT_MARGIN && left <= maxLeft;
  const startLeft = trigger.left;
  const endLeft = trigger.right - menuWidth;
  const [preferred, fallback] = align === "end" ? [endLeft, startLeft] : [startLeft, endLeft];
  if (fits(preferred)) return preferred;
  if (fits(fallback)) return fallback;
  return Math.max(VIEWPORT_MARGIN, Math.min(preferred, maxLeft));
}

function DropdownMenuContent({
  children,
  className,
  align = "end",
}: {
  children: React.ReactNode;
  className?: string;
  align?: "start" | "end";
}) {
  const { open, closeMenu, triggerRef, contentRef, openFocusEdge, triggerId, menuId } =
    React.useContext(DropdownMenuContext);
  const [position, setPosition] = React.useState({ top: 0, left: 0 });

  React.useLayoutEffect(() => {
    if (!open || !triggerRef.current || !contentRef.current) return;
    const triggerRect = triggerRef.current.getBoundingClientRect();
    const menuHeight = contentRef.current.offsetHeight;
    const gap = 4;

    let top = triggerRect.bottom + gap;
    // Flip above trigger if menu overflows viewport bottom
    if (top + menuHeight > window.innerHeight) {
      top = triggerRect.top - menuHeight - gap;
    }
    // Constrain to viewport top if flipped menu also overflows
    if (top < 8) {
      top = 8;
    }

    setPosition({
      top,
      left: horizontalPlacement(triggerRect, contentRef.current.offsetWidth, align),
    });
  }, [open, align, triggerRef, contentRef]);

  React.useLayoutEffect(() => {
    if (open) focusOnOpen(contentRef.current, openFocusEdge.current);
  }, [open, contentRef, openFocusEdge]);

  React.useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (
        contentRef.current && !contentRef.current.contains(e.target as Node) &&
        triggerRef.current && !triggerRef.current.contains(e.target as Node)
      ) {
        closeMenu();
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      // An Escape that ends a text composition (the option search) belongs to the input method.
      if (e.key === "Escape" && !e.isComposing && e.keyCode !== 229) {
        closeMenu();
      }
    }
    function handleScroll(e: Event) {
      // Scrolling a bounded list INSIDE the menu must not dismiss it — only
      // page/container scroll outside the menu invalidates the anchored
      // position this close-on-scroll exists to protect.
      if (
        contentRef.current &&
        e.target instanceof Node &&
        contentRef.current.contains(e.target)
      ) {
        return;
      }
      closeMenu();
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [open, closeMenu, triggerRef, contentRef]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    // Handled here, not only on the document: a wrapper that stops keydown
    // from bubbling (KanbanTableView's row menu) would otherwise swallow it.
    if (event.key === "Escape" && !event.nativeEvent.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      closeMenu({ focusTrigger: true });
      return;
    }
    if (event.key === "Tab") {
      // The menu sits right after its trigger in the tab order, so Tab moves
      // on from the trigger and Shift+Tab lands back on it.
      if (event.shiftKey) event.preventDefault();
      triggerRef.current?.focus(WITHOUT_SCROLL);
      closeMenu();
      return;
    }
    // A text field inside the menu keeps its keys; only the arrows lead out
    // of it into the items.
    if (isTextField(target) && event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      return;
    }
    if (isActivationKey(event.key)) {
      // Items that run themselves from their own key handler mark it handled.
      if (target.matches(MENU_ITEM_SELECTOR) && !event.defaultPrevented) {
        event.preventDefault();
        target.click();
      }
      return;
    }

    const items = enabledItemsIn(contentRef.current);
    const field = fieldIn(contentRef.current);
    // The arrows step through a field heading the menu as through an item;
    // Home and End stay on the items.
    const stops =
      field && (event.key === "ArrowDown" || event.key === "ArrowUp")
        ? [field, ...items]
        : items;
    if (stops.length === 0) return;
    const next = stepIndex(event.key, stops.indexOf(target), stops.length);
    if (next !== null) {
      event.preventDefault();
      stops[next]!.focus(WITHOUT_SCROLL);
      return;
    }
    if (isTypeaheadKey(event)) {
      const typed = event.key.toLocaleLowerCase();
      const current = items.indexOf(target);
      const onward = [...items.slice(current + 1), ...items.slice(0, current + 1)];
      const match = onward.find((item) => typeaheadText(item).startsWith(typed));
      if (match) {
        event.preventDefault();
        match.focus(WITHOUT_SCROLL);
      }
    }
  };

  if (!open) return null;
  return createPortal(
    <div
      ref={contentRef}
      id={menuId}
      role="menu"
      aria-labelledby={triggerId}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      style={{
        position: "fixed",
        top: position.top,
        left: position.left,
        maxWidth: `calc(100vw - ${VIEWPORT_MARGIN * 2}px)`,
      }}
      className={cn(
        "z-50 min-w-[12rem] overflow-hidden rounded-[var(--radius-cap)] border border-border bg-popover p-1 text-popover-foreground shadow-float outline-none",
        className,
      )}
    >
      {children}
    </div>,
    document.body,
  );
}

function DropdownMenuItem({
  children,
  className,
  onClick,
  onKeyDown,
  onFocus,
  // Copy actions render a transient "copied" confirmation in place — closing
  // the menu on click would unmount that feedback before anyone sees it.
  closeOnClick = true,
  textValue,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  closeOnClick?: boolean;
  /** What a typed character matches, when the text holds more than the name seen. */
  textValue?: string;
}) {
  const { activeItemId, setActiveItemId, closeAfterActivation } =
    React.useContext(DropdownMenuContext);
  const itemId = React.useId();
  return (
    <div
      role="menuitem"
      // The focused item carries a control boundary: the accent fill alone sits under 3:1.
      className={cn(
        "relative flex cursor-pointer select-none items-center gap-2 min-h-[34px] rounded-[var(--radius-sm)] px-2.5 py-1.5 text-body outline-none pointer-coarse:min-h-[44px] transition-colors duration-150 hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-control",
        className,
      )}
      {...props}
      data-text-value={textValue}
      tabIndex={activeItemId === itemId ? 0 : -1}
      onFocus={(event) => {
        onFocus?.(event);
        setActiveItemId(itemId);
      }}
      onClick={(event) => {
        onClick?.(event);
        // A click no pointer made (detail 0) is Enter, Space or assistive tech.
        if (closeOnClick) closeAfterActivation(event.detail === 0);
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        // An item that ran itself from its own Enter or Space handler still
        // closes the menu, as its click would have.
        if (event.defaultPrevented && closeOnClick && isActivationKey(event.key)) {
          closeAfterActivation(true);
        }
      }}
    >
      {children}
    </div>
  );
}

function DropdownMenuSeparator({
  className,
}: {
  className?: string;
}) {
  return (
    <div
      role="separator"
      className={cn(
        "-mx-1 my-1 h-px bg-border",
        className,
      )}
    />
  );
}

// Not an item: the arrows pass it by and the menu is named by its trigger. A
// caller can still name a group of items after it, by its id.
function DropdownMenuLabel({
  children,
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="presentation"
      {...props}
      className={cn(
        "px-2.5 pb-1 pt-2 text-fine font-semibold text-muted-foreground",
        className,
      )}
    >
      {children}
    </div>
  );
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
};
