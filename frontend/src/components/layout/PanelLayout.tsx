// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

type View = "home" | "decision";
const columns = [0, 1, 2] as const;
type Column = typeof columns[number];
type Sizes = [number, number, number];
type Preferences = { visible: Column[]; widths: Record<string, Sizes> };
const defaults = (): Preferences => ({ visible: [...columns], widths: {} });

function readPreferences(key: string): Preferences {
  try {
    const saved: Preferences | null = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (!Array.isArray(saved?.visible)) return defaults();
    const visible = columns.filter(i => saved.visible.includes(i));
    if (!visible.length || !saved.widths) return defaults();
    return { visible, widths: saved.widths };
  } catch {
    return defaults();
  }
}

// Freeze any pane below its minimum, then redistribute the remaining space.
function widthsFor(width: number, visible: Column[], weights: Sizes, min: Sizes): Sizes {
  const result: Sizes = [0, 0, 0];
  let available = width;
  let flexible = visible;
  while (flexible.length) {
    const total = flexible.reduce<number>((sum, i) => sum + weights[i], 0);
    const size = (i: Column) => available * weights[i] / total;
    const small = flexible.find(i => size(i) < min[i]);
    if (small === undefined) {
      for (const i of flexible) result[i] = size(i);
      break;
    }
    result[small] = min[small];
    available -= min[small];
    flexible = flexible.filter(i => i !== small);
  }
  return result;
}

const controlClass = "inline-flex min-h-[32px] min-w-[32px] shrink-0 items-center justify-center gap-[6px] rounded-sm px-[6px] text-small font-semibold text-ink-2 hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-default pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]";

export function usePanels(view: View) {
  const { t } = useTranslation();
  const id = useId();
  const containerRef = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(window.innerWidth);
  const [expanded, setExpanded] = useState<Column | null>(null);
  const [highlighted, highlight] = useState<Column | null>(null);
  const key = "backplane.panels." + view;
  const [layout, save] = useState(() => readPreferences(key));
  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(layout));
    } catch {
      // Layout changes still work when storage is unavailable.
    }
  }, [key, layout]);
  useLayoutEffect(() => {
    const target = containerRef.current;
    const measure = () => setWidth(target?.clientWidth || window.innerWidth);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (target) observer?.observe(target);
    window.addEventListener("resize", measure);
    measure();
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const isDesktop = width >= 941;
  const narrow = view === "home" && width < 1160;
  const min: Sizes = view === "decision" ? [194, 326, 326] : [narrow ? 64 : 178, 330, 348];
  const ratios: Sizes = view === "decision"
    ? [0.213, 0.418, 0.369]
    : narrow ? [64, (width - 64) * 0.44, (width - 64) * 0.56] : [0.14, 0.36, 0.5];
  const labels: [string, string, string] = view === "home"
    ? [t("resolutionPanels.navigation"), t("resolutionPanels.workspaces"), t("resolutionPanels.summary")]
    : [t("resolutionPanels.inbox"), t("resolutionPanels.answer"), t("resolutionPanels.reference")];
  const visible = expanded === null ? layout.visible : [expanded];
  const combination = (narrow ? "compact" : "wide") + visible.join("");
  const saved = layout.widths[combination];
  const valid = Array.isArray(saved) && visible.every(i => Number.isFinite(saved[i]) && saved[i] > 0);
  const sizes = widthsFor(width, visible, valid ? saved : ratios, min);
  const isVisible = (i: Column) => visible.includes(i);
  const reveal = useCallback((i: Column) => {
    setExpanded(null);
    save(prev => prev.visible.includes(i) ? prev : {
      ...prev, visible: columns.filter(c => c === i || prev.visible.includes(c)),
    });
  }, []);
  function hide(i: Column) {
    save(prev => {
      const remaining = prev.visible.filter(c => c !== i);
      if (view === "decision" && i === 2 && !remaining.includes(1)) remaining.push(1);
      return remaining.length ? { ...prev, visible: remaining } : prev;
    });
  }
  function restore() {
    setExpanded(null);
    save(defaults());
  }
  function move(left: Column, right: Column, delta: number, base = sizes) {
    const next: Sizes = [...base];
    const sum = base[left] + base[right];
    next[left] = Math.max(min[left], Math.min(sum - min[right], base[left] + delta));
    next[right] = sum - next[left];
    save(prev => ({ ...prev, widths: { ...prev.widths, [combination]: next } }));
  }

  const controls = isDesktop ? (
    <div role="group" aria-label={t("resolutionPanels.layout")} className="flex shrink-0 items-center gap-[2px] border-l border-border pl-[8px]">
      {columns.map(i => {
        const shown = isVisible(i);
        const label = t(shown ? "resolutionPanels.hide" : "resolutionPanels.show", { name: labels[i] });
        return (
          <button
            type="button"
            key={i}
            className={cn(controlClass, shown && "text-primary")}
            title={label}
            aria-label={label}
            aria-controls={id + i}
            aria-expanded={shown}
            disabled={shown && visible.length === 1}
            onClick={() => shown ? hide(i) : reveal(i)}
            onFocus={() => highlight(i)}
            onBlur={() => highlight(null)}
            onMouseEnter={() => highlight(i)}
            onMouseLeave={() => highlight(null)}
          >
            <svg aria-hidden="true" width="21" height="18" viewBox="0 0 24 20" stroke="currentColor" fill="none" strokeWidth="1.5">
              <rect x="1" y="2" width="22" height="16" rx="2" />
              <rect x={3.5 + i * 6} y="4.5" width="5" height="11" rx="0.7" stroke="none" fill="currentColor" opacity={shown ? 1 : 0.3} />
            </svg>
            <span className={cn("hidden min-[1340px]:inline", !shown && "line-through")}>{labels[i]}</span>
          </button>
        );
      })}
      <button type="button" className={controlClass} onClick={restore} title={t("resolutionPanels.reset")} aria-label={t("resolutionPanels.reset")}>
        <RotateCcw aria-hidden className="size-[15px]" />
      </button>
    </div>
  ) : null;

  return {
    id, labels, controls, containerRef, isDesktop, visible, isVisible, reveal, hide,
    min, sizes, move, restore, highlighted, expanded, compact: isDesktop && sizes[0] < 178,
    toggleExpanded: (i: Column) => setExpanded(prev => prev === i ? null : i),
  };
}

export type Panels = ReturnType<typeof usePanels>;

function Divider({ panels, left, right }: { panels: Panels; left: Column; right: Column }) {
  const { t } = useTranslation();
  const { sizes, min, move, labels } = panels;
  const drag = useRef<{ id: number; x: number; widths: Sizes } | null>(null);
  const sum = sizes[left] + sizes[right];
  const label = t("resolutionPanels.resize", { first: labels[left], second: labels[right] });
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-controls={panels.id + left}
      aria-label={label}
      aria-valuemin={min[left]}
      aria-valuemax={Math.round(sum - min[right])}
      aria-valuenow={Math.round(sizes[left])}
      aria-valuetext={t("resolutionPanels.pixels", { value: Math.round(sizes[left]) })}
      title={label}
      tabIndex={0}
      className="absolute inset-y-0 right-0 z-10 flex w-[16px] translate-x-1/2 cursor-col-resize touch-none justify-center outline-none select-none before:w-px before:bg-border hover:before:bg-primary focus-visible:before:w-[3px] focus-visible:before:bg-ring active:before:bg-primary pointer-coarse:w-[24px]"
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        drag.current = { id: event.pointerId, x: event.clientX, widths: sizes };
      }}
      onPointerMove={event => {
        const start = drag.current;
        if (start?.id === event.pointerId) move(left, right, event.clientX - start.x, start.widths);
      }}
      onPointerUp={() => { drag.current = null; }}
      onLostPointerCapture={() => { drag.current = null; }}
      onDoubleClick={panels.restore}
      onKeyDown={event => {
        const step = event.shiftKey ? 48 : 12;
        const delta = { ArrowLeft: -step, ArrowRight: step, Home: -sum, End: sum }[event.key];
        if (delta === undefined) return;
        event.preventDefault();
        move(left, right, delta);
      }}
    />
  );
}

export function PanelLayout({ panels, children }: { panels: Panels; children: [ReactNode, ReactNode, ReactNode] }) {
  const { isDesktop, sizes, visible } = panels;
  return (
    <div
      className={cn("min-w-0", isDesktop && "isolate grid h-full min-h-0 grid-rows-[minmax(0,1fr)]")}
      style={isDesktop ? { gridTemplateColumns: sizes.map(w => w + "px").join(" ") } : undefined}
    >
      {columns.map(i => {
        const right = visible.find(c => c > i);
        return (
          <div
            key={i}
            id={panels.id + i}
            role="region"
            aria-label={panels.labels[i]}
            hidden={isDesktop ? !panels.isVisible(i) : children[i] == null}
            className="relative min-w-0"
            style={isDesktop ? { gridColumn: i + 1, gridRow: 1 } : undefined}
          >
            <div
              data-panel-body={i}
              className={cn(
                isDesktop && "@container h-full overflow-auto overscroll-contain",
                panels.highlighted === i && "outline-2 -outline-offset-2 outline-primary",
              )}
            >
              {children[i]}
            </div>
            {isDesktop && panels.isVisible(i) && right !== undefined && <Divider panels={panels} left={i} right={right} />}
          </div>
        );
      })}
    </div>
  );
}
