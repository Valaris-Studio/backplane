// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, type ReactNode } from "react";
import { Link, type To } from "react-router-dom";
import { cn } from "@/lib/utils";
import { Figure } from "./Figure";

export interface TotalsLineItem {
  key: string;
  value: number | string;
  label: ReactNode;
  to?: To;
}

interface TotalsLineProps {
  items: TotalsLineItem[];
  className?: string;
}

function ItemContent({ item }: { item: TotalsLineItem }) {
  return (
    <>
      <Figure className="text-figure text-foreground">{item.value}</Figure> {item.label}
    </>
  );
}

// Items never break inside; the spaces around each separator are the only places the line may wrap.
// With a coarse pointer each link fills a 24px line box (a 24px hit area); the line's -3px margins keep a
// single line where it was, and wrapped lines step 24px apart so neighbouring hit areas never overlap.
export function TotalsLine({ items, className }: TotalsLineProps) {
  if (items.length === 0) return null;

  return (
    <p className={cn("text-small text-ink-2 pointer-coarse:-my-[3px] pointer-coarse:leading-[24px]", className)}>
      {items.map((item, index) => (
        <Fragment key={item.key}>
          {index > 0 && (
            <>
              {" "}
              <span aria-hidden="true" className="text-muted-foreground">
                ·
              </span>{" "}
            </>
          )}
          {item.to !== undefined ? (
            <Link
              to={item.to}
              className="rounded-sm whitespace-nowrap pointer-coarse:inline-block pointer-coarse:leading-[24px] underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:text-foreground hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <ItemContent item={item} />
            </Link>
          ) : (
            <span className="whitespace-nowrap">
              <ItemContent item={item} />
            </span>
          )}
        </Fragment>
      ))}
    </p>
  );
}
