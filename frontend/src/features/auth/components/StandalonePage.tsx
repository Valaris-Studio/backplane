// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { PRODUCT_NAME } from "@/components/brand/product-name";
import { Lamp, type LampKind } from "@/components/signal";
import { cn } from "@/lib/utils";

const COLUMN_WIDTH = {
  form: "max-w-[380px]",
  review: "max-w-[560px]",
} as const;

// A page a person meets before or outside a workspace (sign-in, first-run
// setup, agent consent, device pairing): the brand on a ruled bar, then one
// column on the canvas. The mark is not a link: signed out, home would only
// send the person back here.
export function StandalonePage({
  children,
  width = "form",
  testId,
}: {
  children: ReactNode;
  width?: keyof typeof COLUMN_WIDTH;
  testId?: string;
}) {
  return (
    <div data-testid={testId} className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="flex h-[var(--topbar-height)] shrink-0 items-center border-b border-border px-4 md:px-10">
        {/* The same mark and name as the global bar's brand, without its link. */}
        <span className="inline-flex items-center gap-2.5 font-display text-body font-bold tracking-[-0.01em]">
          <BrandLogo alt="" className="size-[22px] shrink-0 object-contain" />
          {PRODUCT_NAME}
        </span>
      </header>
      <main className="flex flex-1 justify-center px-[16px] pt-[clamp(40px,11vh,104px)] pb-16 sm:px-6">
        <div className={cn("w-full min-w-0", COLUMN_WIDTH[width])}>{children}</div>
      </main>
    </div>
  );
}

export function StandaloneHeading({ title, lead }: { title: ReactNode; lead?: ReactNode }) {
  return (
    <div>
      <h1 className="font-display text-title font-semibold tracking-[-0.015em] text-balance">{title}</h1>
      {lead ? <p className="mt-2 text-body text-pretty text-ink-2">{lead}</p> : null}
    </div>
  );
}

export function StandaloneFacts({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("border-t border-border text-body", className)}>{children}</dl>;
}

// One fact per row, on fine rules; the term stacks above its value on a phone
// so a long value never squeezes the label.
export function StandaloneFact({
  term,
  className,
  children,
}: {
  term: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-x-4 gap-y-0.5 border-b border-border py-2.5 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
      <dt className="text-small text-muted-foreground">{term}</dt>
      <dd className={cn("min-w-0 wrap-anywhere", className)}>{children}</dd>
    </div>
  );
}

// Where a flow ends: lamp plus heading plus what happens next, announced.
export function StandaloneOutcome({
  lamp,
  title,
  body,
  children,
}: {
  lamp: LampKind;
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <section role="status" className="mt-7 border-t border-border pt-5">
      <h2 className="flex items-center gap-2.5 font-display text-section font-semibold tracking-[-0.005em]">
        <Lamp kind={lamp} />
        {title}
      </h2>
      <p className="mt-1.5 text-body text-pretty text-ink-2">{body}</p>
      {children}
    </section>
  );
}
