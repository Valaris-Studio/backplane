// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { Link, type To } from "react-router-dom";
import { cn } from "@/lib/utils";
import { Figure } from "./Figure";
import { Lamp, type LampKind } from "./Lamp";

export interface StatusClause {
  key: string;
  count: number | string;
  kind?: LampKind;
  label: ReactNode;
  to?: To;
  onClick?: () => void;
}

interface StatusSentenceProps {
  clauses: StatusClause[];
  quiet: ReactNode;
  label: string;
  className?: string;
}

const CLAUSE_CONTROL =
  "group inline-flex items-center gap-[8px] rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const CLAUSE_WORDS =
  "underline decoration-control decoration-1 underline-offset-[5px] transition-colors duration-150 ease-out group-hover:text-foreground group-hover:decoration-foreground";

function isZero(count: StatusClause["count"]) {
  return count === 0 || count === "0";
}

// The literal space keeps the accessible name a phrase ("2 decisions waiting on you");
// inside the flex row it collapses, so the gap alone sets the visual spacing.
function ClauseContent({ clause, interactive }: { clause: StatusClause; interactive: boolean }) {
  return (
    <>
      {clause.kind && <Lamp kind={clause.kind} />}
      <Figure className="font-bold text-foreground">{clause.count}</Figure>{" "}
      <span className={cn(interactive && CLAUSE_WORDS)}>{clause.label}</span>
    </>
  );
}

function Clause({ clause }: { clause: StatusClause }) {
  if (clause.to !== undefined) {
    return (
      <Link to={clause.to} className={CLAUSE_CONTROL}>
        <ClauseContent clause={clause} interactive />
      </Link>
    );
  }
  if (clause.onClick) {
    return (
      <button type="button" onClick={clause.onClick} className={cn(CLAUSE_CONTROL, "cursor-pointer")}>
        <ClauseContent clause={clause} interactive />
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-[8px]">
      <ClauseContent clause={clause} interactive={false} />
    </span>
  );
}

export function StatusSentence({ clauses, quiet, label, className }: StatusSentenceProps) {
  const litClauses = clauses.filter((clause) => !isZero(clause.count));

  if (litClauses.length === 0) {
    return <p className={cn("text-lead text-muted-foreground", className)}>{quiet}</p>;
  }

  return (
    <nav aria-label={label} className={className}>
      {/* role="list" is explicit because WebKit drops the implicit role once list styling is removed. */}
      <ul role="list" className="flex flex-wrap items-center gap-x-[24px] gap-y-[6px] text-lead font-medium text-ink-2">
        {litClauses.map((clause) => (
          <li key={clause.key} className="max-w-full">
            <Clause clause={clause} />
          </li>
        ))}
      </ul>
    </nav>
  );
}
