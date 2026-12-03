// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { ArrowRight } from "lucide-react";
import { ContextLink } from "@/components/shared/ContextLink";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface StackedBarsSegment {
  key: string;
  label: string;
  /** Any CSS colour; callers pass a `var(--color-series-*)` token. */
  color: string;
  value: number;
}

export interface StackedBarsBucket {
  id: string;
  /** The whole bar as one sentence, for assistive tech. */
  label: string;
  heading: string;
  totalLabel: string;
  /** Omit to leave this bar unlabelled on the axis. */
  axisLabel?: string;
  /** Bottom to top. Zero values take no space and are left out of the readout. */
  segments: StackedBarsSegment[];
  /** No events, but the data covers this bucket: marked on the baseline. */
  quiet?: boolean;
  /**
   * Outside what the data covers: the slot keeps its place on the axis, but
   * nothing is drawn, read out, announced or reachable by keyboard.
   */
  inactive?: boolean;
  weekend?: boolean;
  /** Set on a bucket that is still filling up; describes it to assistive tech. */
  partialLabel?: string;
  href?: string;
}

export interface StackedBarsTick {
  value: number;
  label: string;
}

interface StackedBarsProps {
  label: string;
  buckets: StackedBarsBucket[];
  /** Top of the y axis; a bar's height is its total as a share of this. */
  max: number;
  ticks: StackedBarsTick[];
  linkLabel: string;
  className?: string;
  /** Centred over the plot, e.g. a "nothing matches" notice. */
  children?: React.ReactNode;
}

const ENTRANCE_SECONDS = 0.32;
const ENTRANCE_STAGGER_SECONDS = 0.008;
const ENTRANCE_STAGGER_CAP_SECONDS = 0.24;
// Up to this many bars each one can afford a broader column.
const BROAD_BAR_BUCKET_LIMIT = 14;
// Past this many bars a slot is narrower than its label, so the last label
// hangs from the right edge instead of centring and spilling out of the plot.
const CENTRED_LAST_LABEL_BUCKET_LIMIT = 7;
const PARTIAL_HATCH =
  "repeating-linear-gradient(135deg, transparent 0 3px, color-mix(in oklab, var(--color-card) 55%, transparent) 3px 5px)";

const NAVIGATION_KEYS = ["ArrowLeft", "ArrowRight", "Home", "End"] as const;
type NavigationKey = (typeof NAVIGATION_KEYS)[number];

function isNavigationKey(key: string): key is NavigationKey {
  return (NAVIGATION_KEYS as readonly string[]).includes(key);
}

function totalOf(bucket: StackedBarsBucket) {
  return bucket.segments.reduce((sum, segment) => sum + segment.value, 0);
}

/**
 * Stacked bar chart in plain HTML: heights are percentages and segments share
 * a column by `flex-grow`, so nothing is measured and the chart follows its
 * container. Purely presentational; every string arrives finished.
 */
export function StackedBars({
  label,
  buckets,
  max,
  ticks,
  linkLabel,
  className,
  children,
}: StackedBarsProps) {
  const reducedMotion = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  // A pinned readout ignores hover, so the pointer can travel to its link.
  const [pinned, setPinned] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLDivElement>(null);
  const focusLinkOncePinned = useRef(false);

  useEffect(() => {
    if (!pinned || !focusLinkOncePinned.current) return;
    focusLinkOncePinned.current = false;
    readoutRef.current?.querySelector("a")?.focus();
  }, [pinned, activeIndex]);

  if (buckets.length === 0) return null;

  const lastIndex = buckets.length - 1;
  const stops = buckets.flatMap((bucket, index) => (bucket.inactive ? [] : [index]));
  const lastStop = stops.length - 1;
  const active =
    activeIndex !== null && activeIndex <= lastIndex ? activeIndex : null;
  const activeBucket = active === null ? null : buckets[active]!;
  const broadBars = buckets.length <= BROAD_BAR_BUCKET_LIMIT;
  const lastLabelHangsRight = buckets.length > CENTRED_LAST_LABEL_BUCKET_LIMIT;
  const longestTickLabel = Math.max(...ticks.map((tick) => tick.label.length), 1);

  const clear = () => {
    setActiveIndex(null);
    setPinned(false);
    setAnnouncement("");
  };

  const pointAt = (index: number) => {
    setActiveIndex(index);
    setPinned(false);
    setAnnouncement(buckets[index]!.label);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const onPlot = event.target === plotRef.current;
    if (event.key === "Escape") {
      if (active === null) return;
      event.preventDefault();
      clear();
      plotRef.current?.focus();
      return;
    }
    if (isNavigationKey(event.key)) {
      event.preventDefault();
      if (stops.length === 0) return;
      const from = active === null ? null : stops.indexOf(active);
      // The first arrow press lands on the newest bar, the one most looked for.
      const stop = {
        ArrowLeft: from === null ? lastStop : Math.max(0, from - 1),
        ArrowRight: from === null ? lastStop : Math.min(lastStop, from + 1),
        Home: 0,
        End: lastStop,
      }[event.key];
      pointAt(stops[stop]!);
      if (!onPlot) plotRef.current?.focus();
      return;
    }
    // Enter and Space on the readout's own link must reach the link.
    if (onPlot && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      if (stops.length === 0) return;
      focusLinkOncePinned.current = true;
      setActiveIndex(active ?? stops[lastStop]!);
      setPinned(true);
    }
  };

  const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    if (!rootRef.current?.contains(event.relatedTarget)) clear();
  };

  const readoutRows =
    activeBucket?.segments
      .filter((segment) => segment.value > 0)
      .sort((a, b) => b.value - a.value) ?? [];
  const activeCenterPercent =
    active === null ? 0 : ((active + 0.5) / buckets.length) * 100;
  const readoutOnRight = active !== null && active < buckets.length / 2;

  return (
    <div
      ref={rootRef}
      className={cn("relative", className)}
      // Room for the tick labels, sized from the longest one.
      style={
        {
          "--tick-gutter": `calc(${longestTickLabel}ch + 0.75rem)`,
          paddingLeft: "var(--tick-gutter)",
        } as React.CSSProperties
      }
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
    >
      <div className="relative">
        <div className="relative h-[140px] sm:h-[168px]">
          {ticks.map((tick) => (
            <div
              key={tick.value}
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute inset-x-0 border-t",
                tick.value === 0 ? "border-border" : "border-border/60",
              )}
              style={{ bottom: `${(tick.value / max) * 100}%` }}
            >
              <span className="absolute right-full mr-2 -translate-y-1/2 whitespace-nowrap text-[0.68rem] leading-none tabular-nums text-muted-foreground">
                {tick.label}
              </span>
            </div>
          ))}

          <div
            ref={plotRef}
            role="group"
            aria-label={label}
            tabIndex={0}
            className="absolute inset-0 flex rounded-[2px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            {buckets.map((bucket, index) => {
              if (bucket.inactive) {
                return (
                  <div
                    key={bucket.id}
                    aria-hidden="true"
                    data-inactive="true"
                    className="min-w-0 flex-1"
                  />
                );
              }
              const total = totalOf(bucket);
              const isActive = index === active;
              return (
                <div
                  key={bucket.id}
                  role="img"
                  aria-label={bucket.label}
                  aria-description={bucket.partialLabel}
                  data-quiet={bucket.quiet ? "true" : undefined}
                  data-partial={bucket.partialLabel ? "true" : undefined}
                  data-active={isActive ? "true" : undefined}
                  className={cn(
                    "@container relative flex min-w-0 flex-1 cursor-pointer flex-col items-center justify-end",
                    bucket.weekend && "bg-muted/60",
                    isActive && "bg-primary/10",
                  )}
                  onPointerEnter={(event) => {
                    // Touch has no hover; its tap arrives as the click below.
                    if (event.pointerType === "touch" || pinned) return;
                    setActiveIndex(index);
                  }}
                  onPointerLeave={(event) => {
                    if (event.pointerType === "touch" || pinned) return;
                    setActiveIndex(null);
                  }}
                  onClick={() => {
                    if (pinned && isActive) {
                      clear();
                      return;
                    }
                    setActiveIndex(index);
                    setPinned(true);
                  }}
                >
                  {total > 0 ? (
                    <BarStack
                      bucket={bucket}
                      heightPercent={(total / max) * 100}
                      wide={broadBars}
                      entranceDelay={
                        reducedMotion
                          ? null
                          : Math.min(
                              index * ENTRANCE_STAGGER_SECONDS,
                              ENTRANCE_STAGGER_CAP_SECONDS,
                            )
                      }
                    />
                  ) : (
                    bucket.quiet && (
                      <span
                        data-testid="stacked-bars-quiet-marker"
                        className="mb-0.5 size-[5px] rounded-full border-[1.5px] border-muted-foreground/70"
                      />
                    )
                  )}
                </div>
              );
            })}
          </div>

          {children && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <div className="pointer-events-auto">{children}</div>
            </div>
          )}
        </div>

        <div aria-hidden="true" className="mt-1.5 flex h-4">
          {buckets.map((bucket, index) => (
            <div key={bucket.id} className="relative min-w-0 flex-1">
              {bucket.axisLabel !== undefined && (
                <span
                  className={cn(
                    "absolute top-0 whitespace-nowrap text-[0.68rem] leading-4 text-muted-foreground",
                    lastLabelHangsRight && index === lastIndex
                      ? "right-0"
                      : "left-1/2 -translate-x-1/2",
                    index === active && "font-semibold text-foreground",
                  )}
                >
                  {bucket.axisLabel}
                </span>
              )}
            </div>
          ))}
        </div>

        {activeBucket && (
          <motion.div
            ref={readoutRef}
            data-testid="stacked-bars-readout"
            data-pinned={pinned ? "true" : undefined}
            className={cn(
              // As a strip it spans the card, back out over the tick gutter.
              "-ml-[var(--tick-gutter)] mt-3 readout-floats:ml-0",
              "rounded-[var(--radius-cap)] border border-border bg-[color:var(--color-surface-1)] px-3 py-2.5 text-xs text-popover-foreground",
              "readout-floats:absolute readout-floats:top-0 readout-floats:z-10 readout-floats:mt-0 readout-floats:w-max readout-floats:min-w-[11.5rem] readout-floats:max-w-[min(17rem,calc(50%-1.5rem))] readout-floats:bg-popover readout-floats:shadow-panel",
              !pinned && "readout-floats:pointer-events-none",
            )}
            // Beside the bar, on whichever side has more room, so it never
            // leaves the plot. Only the floating layout reads these offsets.
            style={
              readoutOnRight
                ? { left: `calc(${activeCenterPercent}% + 1.25rem)` }
                : { right: `calc(${100 - activeCenterPercent}% + 1.25rem)` }
            }
            {...(reducedMotion
              ? {}
              : {
                  initial: { opacity: 0, y: 4 },
                  animate: { opacity: 1, y: 0 },
                  transition: { duration: 0.12, ease: "easeOut" as const },
                })}
          >
            <p className="flex items-baseline justify-between gap-4 font-semibold text-foreground">
              <span>{activeBucket.heading}</span>{" "}
              <span className="tabular-nums">{activeBucket.totalLabel}</span>
            </p>
            {readoutRows.length > 0 && (
              <ul className="mt-1.5 space-y-0.5">
                {readoutRows.map((segment) => (
                  <li
                    key={segment.key}
                    className="flex items-center justify-between gap-4 text-muted-foreground"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="h-[3px] w-2.5 shrink-0 rounded-full forced-colors:border forced-colors:border-[CanvasText]"
                        style={{ backgroundColor: segment.color }}
                      />
                      <span className="max-w-[220px] truncate">
                        {segment.label}
                      </span>
                    </span>{" "}
                    <span className="font-semibold tabular-nums text-foreground">
                      {formatNumber(segment.value)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {activeBucket.href && (
              <ContextLink
                to={activeBucket.href}
                // Reachable by Tab only once pinned, so the plot stays one stop.
                tabIndex={pinned ? 0 : -1}
                className="mt-2 inline-flex items-center gap-1 rounded-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {linkLabel}
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </ContextLink>
            )}
          </motion.div>
        )}
      </div>

      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </div>
  );
}

interface BarStackProps {
  bucket: StackedBarsBucket;
  heightPercent: number;
  wide: boolean;
  /** Seconds before this bar grows in; null renders it in place. */
  entranceDelay: number | null;
}

function BarStack({ bucket, heightPercent, wide, entranceDelay }: BarStackProps) {
  const animated = entranceDelay !== null;
  const className = cn(
    // column-reverse: the first segment sits on the baseline and segments that
    // hit their 2px floor overflow upward, never below the axis.
    "flex flex-col-reverse gap-px @[16px]:gap-0.5",
    wide ? "w-[min(2.75rem,68%)]" : "w-[min(1.75rem,68%)]",
    animated && "transition-[height] duration-150 ease-out",
  );
  const segments = bucket.segments
    .filter((segment) => segment.value > 0)
    .map((segment) => (
      <i
        key={segment.key}
        data-series={segment.key}
        className={cn(
          "block min-h-[2px] basis-0 last:rounded-t-[2px] forced-colors:border forced-colors:border-[CanvasText]",
          animated && "transition-[flex-grow] duration-150 ease-out",
        )}
        style={{
          flexGrow: segment.value,
          backgroundColor: segment.color,
          backgroundImage: bucket.partialLabel ? PARTIAL_HATCH : undefined,
        }}
      />
    ));

  if (!animated) {
    return (
      <div className={className} style={{ height: `${heightPercent}%` }}>
        {segments}
      </div>
    );
  }
  return (
    <motion.div
      className={className}
      style={{ height: `${heightPercent}%`, originY: 1 }}
      initial={{ scaleY: 0 }}
      animate={{ scaleY: 1 }}
      transition={{
        duration: ENTRANCE_SECONDS,
        ease: "easeOut",
        delay: entranceDelay,
      }}
    >
      {segments}
    </motion.div>
  );
}
