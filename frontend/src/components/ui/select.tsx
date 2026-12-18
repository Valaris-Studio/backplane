// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
import { moveFocusAsOverlay } from "@/hooks/use-focus-trap";
import { cn } from "@/lib/utils";

interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  children: React.ReactNode;
  className?: string;
}

interface SelectContextValue {
  value: string;
  onValueChange: (value: string) => void;
  open: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
  // Items register their value→label mapping on mount so SelectValue can show
  // the chosen item's label without callers having to mirror the labels twice.
  registerItem: (value: string, label: React.ReactNode) => void;
  unregisterItem: (value: string) => void;
  labelFor: (value: string) => React.ReactNode;
  // Stable IDs let the trigger announce `aria-controls`/`aria-activedescendant`
  // for screen-reader users; the listbox + items mirror the same root ID.
  listboxId: string;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}

const SelectContext = React.createContext<SelectContextValue>({
  value: "",
  onValueChange: () => {},
  open: false,
  setOpen: () => {},
  registerItem: () => {},
  unregisterItem: () => {},
  labelFor: () => null,
  listboxId: "",
  triggerRef: { current: null },
});

function Select({ value, onValueChange, children, className }: SelectProps) {
  const [open, setOpen] = React.useState(false);
  const labelsRef = React.useRef(new Map<string, React.ReactNode>());
  const [, forceUpdate] = React.useReducer((n: number) => n + 1, 0);
  const listboxId = React.useId();
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = React.useRef(false);

  // Return focus to the trigger when the listbox closes (a11y: ephemeral popup
  // pattern). Only fires on the open→closed transition so the trigger isn't
  // re-focused on mount.
  React.useEffect(() => {
    if (wasOpenRef.current && !open) {
      moveFocusAsOverlay(triggerRef.current);
    }
    wasOpenRef.current = open;
  }, [open]);

  const registerItem = React.useCallback(
    (itemValue: string, label: React.ReactNode) => {
      labelsRef.current.set(itemValue, label);
      forceUpdate();
    },
    [],
  );
  const unregisterItem = React.useCallback((itemValue: string) => {
    labelsRef.current.delete(itemValue);
    forceUpdate();
  }, []);
  const labelFor = React.useCallback(
    (itemValue: string) => labelsRef.current.get(itemValue) ?? null,
    [],
  );

  return (
    <SelectContext.Provider
      value={{
        value,
        onValueChange,
        open,
        setOpen,
        registerItem,
        unregisterItem,
        labelFor,
        listboxId,
        triggerRef,
      }}
    >
      <div className={cn("relative", className)}>{children}</div>
    </SelectContext.Provider>
  );
}

// The visible value belongs in the trigger's name (WCAG 2.5.3): a speech-input
// user says what they see. A field labelled by a <label> or aria-labelledby is
// named by those words followed by the SelectValue it shows (not the trigger
// itself: a self-reference reads the <label> again). An aria-label's words
// become an sr-only span inside the trigger, referenced the same way, so they
// lead the value instead of replacing it (and still label the field).
function spokenText(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

function useNameWithVisibleValue(
  triggerRef: React.RefObject<HTMLButtonElement | null>,
  { triggerId, valueId, wordsId }: { triggerId: string; valueId: string; wordsId: string },
  ariaLabel: string | undefined,
  ariaLabelledBy: string | undefined,
): string | undefined {
  const [labelledBy, setLabelledBy] = React.useState<string | undefined>(ariaLabelledBy);
  // Unkeyed: a <label for> can arrive or leave without this trigger re-rendering
  // its props; settled, since the setter bails out on an unchanged value.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useLayoutEffect(() => {
    const trigger = triggerRef.current;
    let wordIds: string[] = [];
    if (ariaLabel) {
      wordIds = [wordsId];
    } else if (ariaLabelledBy) {
      wordIds = ariaLabelledBy.split(/\s+/).filter((id) => id && id !== triggerId);
    } else if (!ariaLabel && trigger) {
      wordIds = Array.from(trigger.labels ?? []).map((label, index) => {
        if (!label.id) label.id = `${triggerId}-label-${index}`;
        return label.id;
      });
    }
    const valueElement = trigger?.querySelector(`[id="${valueId}"]`);
    // A label that reads exactly as the text shown (a placeholder used as the
    // label, a value named like its field) is said once, not twice.
    const wordsText = spokenText(wordIds.map((id) => document.getElementById(id)?.textContent ?? "").join(" "));
    const saysTheSame = Boolean(valueElement) && wordsText === spokenText(valueElement?.textContent ?? "");
    const next =
      wordIds.length > 0 && valueElement
        ? (saysTheSame ? wordIds : [...wordIds, valueId]).join(" ")
        : ariaLabelledBy;
    setLabelledBy((current) => (current === next ? current : next));
  });
  return labelledBy;
}

const SelectTrigger = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement>
>(({ className, children, "aria-label": ariaLabel, "aria-labelledby": ariaLabelledBy, ...props }, ref) => {
  const { open, setOpen, listboxId, triggerRef } = React.useContext(SelectContext);
  const fallbackId = React.useId();
  const triggerId = props.id ?? fallbackId;
  const wordsId = `${triggerId}-words`;
  const labelledBy = useNameWithVisibleValue(
    triggerRef,
    { triggerId, valueId: `${listboxId}-value`, wordsId },
    ariaLabel,
    ariaLabelledBy,
  );
  // Compose the forwarded ref with the context's triggerRef so the popup can
  // return focus here when it closes.
  const mergedRef = React.useCallback(
    (node: HTMLButtonElement | null) => {
      triggerRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) (ref as React.MutableRefObject<HTMLButtonElement | null>).current = node;
    },
    [ref, triggerRef],
  );
  return (
    <button
      ref={mergedRef}
      type="button"
      className={cn(
        "flex h-[var(--control-height-md)] w-full items-center justify-between gap-2 whitespace-nowrap py-1.5 rounded-[var(--radius-cap)] border border-control bg-card px-3 text-body text-foreground pointer-coarse:min-h-[44px] transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1",
        className,
      )}
      onClick={(event) => {
        props.onClick?.(event);
        if (!event.defaultPrevented) {
          setOpen(!open);
        }
      }}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? listboxId : undefined}
      {...props}
      id={triggerId}
      aria-label={labelledBy ? undefined : ariaLabel}
      aria-labelledby={labelledBy}
    >
      {/* The field's words stay unseen and lead the visible value: "Status All". */}
      {ariaLabel ? (
        <span id={wordsId} className="sr-only">
          {ariaLabel}
        </span>
      ) : null}
      {children}
      <ChevronDown
        className={cn(
          "size-[16px] shrink-0 text-muted-foreground transition-transform duration-150 ease-out-expo motion-reduce:transition-none",
          open && "rotate-180",
        )}
      />
    </button>
  );
});
SelectTrigger.displayName = "SelectTrigger";

function SelectValue({
  placeholder,
  children,
}: {
  placeholder?: string;
  children?: React.ReactNode;
}) {
  const { value, labelFor, listboxId } = React.useContext(SelectContext);
  // The id lets a labelled trigger add the value it shows to its name.
  const valueId = `${listboxId}-value`;
  if (!value) return <span id={valueId}>{placeholder}</span>;
  // Caller can override the rendered label via children; otherwise show the
  // label registered by the matching SelectItem.
  return <span id={valueId}>{children ?? labelFor(value) ?? placeholder}</span>;
}

function SelectContent({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const { open, setOpen, listboxId, triggerRef } = React.useContext(SelectContext);
  const ref = React.useRef<HTMLDivElement>(null);
  const [position, setPosition] = React.useState({ top: 0, left: 0, minWidth: 0 });

  React.useLayoutEffect(() => {
    if (!open || !triggerRef.current || !ref.current) return;
    const triggerRect = triggerRef.current.getBoundingClientRect();
    const menuHeight = ref.current.offsetHeight;
    const gap = 4;

    let top = triggerRect.bottom + gap;
    // Flip above trigger if the popup overflows the viewport bottom
    if (top + menuHeight > window.innerHeight) {
      top = triggerRect.top - menuHeight - gap;
    }
    // Constrain to viewport top if the flipped popup also overflows
    if (top < 8) {
      top = 8;
    }

    setPosition({ top, left: triggerRect.left, minWidth: triggerRect.width });
  }, [open, triggerRef]);

  React.useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (
        ref.current && !ref.current.contains(e.target as Node) &&
        triggerRef.current && !triggerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      // An Escape that ends a text composition belongs to the input method.
      if (e.key === "Escape" && !e.isComposing && e.keyCode !== 229) {
        setOpen(false);
      }
    }
    function handleScroll(e: Event) {
      // Scrolling the bounded option list INSIDE the popup must not dismiss
      // it — only outside scroll invalidates the fixed anchored position.
      if (
        ref.current &&
        e.target instanceof Node &&
        ref.current.contains(e.target)
      ) {
        return;
      }
      setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [open, setOpen, triggerRef]);

  // Portal to <body> so overflow-hidden/transformed ancestors can neither clip
  // the popup nor re-root its position:fixed. Unlike DropdownMenuContent, the
  // portal stays mounted while closed (`hidden`): SelectItem effects register
  // the value→label map that SelectValue reads on the closed trigger.
  return createPortal(
    <div
      ref={ref}
      id={listboxId}
      role="listbox"
      hidden={!open}
      style={{
        position: "fixed",
        top: position.top,
        left: position.left,
        minWidth: position.minWidth,
      }}
      className={cn(
        // z-[60]: many Selects sit inside DialogContent whose overlay is z-50,
        // so the portaled popup must paint above the dialog (RoleCombobox precedent).
        "z-[60] max-h-64 overflow-auto rounded-[var(--radius-cap)] border border-border bg-popover p-1 text-popover-foreground shadow-float",
        className,
      )}
    >
      {children}
    </div>,
    document.body,
  );
}

type SelectItemProps = {
  value: string;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
} & Omit<React.HTMLAttributes<HTMLDivElement>, "onClick">;

function SelectItem({
  value,
  children,
  className,
  disabled = false,
  ...rest
}: SelectItemProps) {
  const {
    value: selectedValue,
    onValueChange,
    setOpen,
    registerItem,
    unregisterItem,
  } = React.useContext(SelectContext);

  React.useEffect(() => {
    registerItem(value, children);
    return () => unregisterItem(value);
  }, [value, children, registerItem, unregisterItem]);

  return (
    <div
      {...rest}
      role="option"
      aria-selected={selectedValue === value}
      aria-disabled={disabled || undefined}
      data-disabled={disabled ? "" : undefined}
      className={cn(
        "relative flex min-h-[34px] w-full cursor-pointer select-none items-center rounded-[var(--radius-sm)] px-2.5 py-1.5 text-body outline-none transition-colors duration-150 pointer-coarse:min-h-[44px]",
        disabled
          ? "cursor-not-allowed opacity-50"
          : "hover:bg-accent hover:text-accent-foreground",
        selectedValue === value &&
          "bg-accent font-semibold text-accent-foreground ring-1 ring-inset ring-control",
        className,
      )}
      onClick={() => {
        // Disabled items must not commit a value or close the popup; the
        // operator can still arrow over them but selection is a no-op.
        if (disabled) return;
        onValueChange(value);
        setOpen(false);
      }}
    >
      {children}
    </div>
  );
}

export { Select, SelectTrigger, SelectValue, SelectContent, SelectItem };
