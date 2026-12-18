// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { ContextLink } from "@/components/shared/ContextLink";
import { EntityLink } from "@/components/shared/EntityLink";
import { INLINE_TOUCH_TARGET } from "@/features/dashboard/utils/link-styles";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import { buildEntityLink } from "@/lib/entity-link";
import { cn } from "@/lib/utils";
import { useReturnNavigation } from "@/providers/ReturnNavigationProvider";
import type { OwnerSession } from "@/types/owner-session";
import { SessionStateBadge } from "./SessionStateBadge";
import { WithheldTitleGlyph } from "./SessionTitle";

const factLinkClass = cn(
  "rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
  INLINE_TOUCH_TARGET,
);
// Each fact stays on one line, capped so the facts wrap between them, not inside one;
// the full value is the link's name and its hover title.
const placeValueClass = "inline-block max-w-[10rem] truncate align-bottom";
const branchValueClass = "inline-block max-w-[24ch] truncate align-bottom font-data text-figure";
// An rtl box puts the ellipsis on the left, so a cut repository keeps its name's end.
const repositoryValueClass = "inline-block max-w-[24ch] truncate align-bottom font-data text-figure [direction:rtl]";

/** "github.com/acme/widgets", "git@github.com:acme/widgets.git" and the like read "acme/widgets". */
export function repositoryLabel(repository: string): string {
  const path = repository
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .replace(/^[^/@]+@/, "")
    // scp-style "host:owner/name", but not "host:2222/owner/name".
    .replace(/^([^/:]+):(?!\d)/, "$1/")
    .replace(/\.git$/i, "");
  return path.split("/").filter(Boolean).slice(-2).join("/") || repository;
}

// Every fact draws its own leading dot (empty alt text, so it is never read). The flow is
// shifted left by one dot inside a clipping box, so the dot of each line's first fact is
// cut off: no line starts or ends with a dot. The 4px padding, cancelled by an equal
// negative margin, keeps focus outlines out of the clip.
function FactLine({ facts, className }: { facts: ReactNode[]; className?: string }) {
  return (
    <div data-fact-line className={cn("-mx-[4px] -mb-[4px] overflow-hidden p-[4px] text-small text-ink-2", className)}>
      <div className="-ml-[1em] flex flex-wrap items-baseline leading-[18px]">
        {facts.map((fact, index) => (
          <span
            key={index}
            className="min-w-0 before:inline-block before:w-[1em] before:text-center before:[content:'·'_/_'']"
          >
            {fact}
          </span>
        ))}
      </div>
    </div>
  );
}

export function OwnerSessionCompactRow({ session }: { session: OwnerSession }) {
  const { t } = useTranslation();
  const navigation = useReturnNavigation();
  const { key: entryKey } = useLocation();
  const disclosureKey = `owner-session-links:${session.id}`;
  const [disclosure, setDisclosure] = useState(() => ({
    entryKey, open: navigation?.readView<boolean>(disclosureKey) ?? false,
  }));
  const linksOpen = disclosure.entryKey === entryKey ? disclosure.open
    : navigation?.readView<boolean>(disclosureKey) ?? false;
  const linksId = useId();
  const title = session.title || (session.coverage === "usage_only"
    ? t("sessions.row.usageOnlyTitle", { agent: session.harness_display_name })
    : t("sessions.row.titleWithheldNoFolder"));
  const href = buildEntityLink({ type: "session", slug: session.workspace_slug, id: session.id })!.href;
  const lastActivity = t("sessions.discovery.lastActivity", { time: formatExactDateTime(session.last_event_at) });
  const linkedItems = t("sessions.discovery.linkedItems", { count: session.link_count });
  const searchHref = (query: string) => `/-/sessions?${new URLSearchParams({ q: query })}`;
  const stateFacts: ReactNode[] = [
    <SessionStateBadge key="state" session={{ ...session, coverage: session.coverage ?? "empty" }} />,
    <span key="agent">{session.harness_display_name}</span>,
    session.child_count > 0 ? <span key="subagents">{t("sessions.discovery.subagents", { count: session.child_count })}</span> : null,
    <time key="time" dateTime={session.last_event_at} title={lastActivity} className="tabular-nums">
      <span aria-hidden>{formatWhen(session.last_event_at)}</span>
      <span className="sr-only">{lastActivity}</span>
    </time>,
  ].filter(Boolean);
  const placeFacts: ReactNode[] = [
    <EntityLink key="workspace" type="workspace" slug={session.workspace_slug} className={factLinkClass}>
      <span className={placeValueClass} title={session.workspace_name}>{session.workspace_name}</span>
    </EntityLink>,
    session.board_id && session.board_name ? (
      <EntityLink key="board" type="board" slug={session.workspace_slug} id={session.board_id} className={factLinkClass}>
        <span className={cn(placeValueClass, "max-w-[9rem]")} title={session.board_name}>{session.board_name}</span>
      </EntityLink>
    ) : null,
    session.repository ? (
      // Named by the full address, which contains the owner and name it shows.
      <ContextLink key="repository" to={searchHref(session.repository)} aria-label={session.repository} className={factLinkClass} title={t("sessions.discovery.searchRelated", { query: session.repository })}>
        <span className={repositoryValueClass}>{repositoryLabel(session.repository)}</span>
      </ContextLink>
    ) : null,
    session.branch ? (
      <ContextLink key="branch" to={searchHref(session.branch)} className={factLinkClass} title={t("sessions.discovery.searchRelated", { query: session.branch })}>
        <span className={branchValueClass}>{session.branch}</span>
      </ContextLink>
    ) : null,
    session.link_preview.length ? (
      <button
        key="linked"
        type="button"
        aria-label={linkedItems}
        aria-expanded={linksOpen}
        aria-controls={linksOpen ? linksId : undefined}
        onClick={() => {
          navigation?.writeView(disclosureKey, !linksOpen);
          setDisclosure({ entryKey, open: !linksOpen });
        }}
        className={cn(factLinkClass, "font-medium underline decoration-control")}
      >
        {linkedItems}
        <ChevronDown aria-hidden className={cn("ml-[3px] inline size-[14px] align-[-2px] transition-transform duration-150 ease-out motion-reduce:transition-none", linksOpen && "rotate-180")} />
      </button>
    ) : null,
  ].filter(Boolean);

  return (
    <li id={`owner-session-${session.id}`} data-return-anchor className="min-w-0 border-b border-border py-[10px]">
      {/* One line, no marquee: the full title is the hover title and unfolds on keyboard focus.
          To a finger its hit area grows to 45px around the 19px line without moving the text. */}
      <ContextLink
        id={`owner-session-link-${session.id}`}
        to={href}
        title={title}
        className="group/title relative flex max-w-full items-baseline gap-[6px] rounded-sm text-row font-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-[13px] pointer-coarse:after:content-['']"
      >
        {!session.title && session.coverage !== "usage_only" ? <WithheldTitleGlyph /> : null}
        <span data-session-title className="min-w-0 truncate group-focus-visible/title:whitespace-normal group-focus-visible/title:[overflow-wrap:anywhere]">{title}</span>
      </ContextLink>
      <FactLine facts={stateFacts} />
      <FactLine facts={placeFacts} className="-mt-[2px]" />
      {linksOpen ? (
        <div id={linksId} className="mt-[4px] flex min-w-0 flex-wrap items-center gap-x-[12px] gap-y-[2px] text-small text-ink-2">
          {session.link_preview.map((link) => (
            <EntityLink key={`${link.entity_type}-${link.entity_id}`} type={link.entity_type} id={link.entity_id} slug={link.workspace_slug} boardId={link.board_id ?? undefined} className={cn(factLinkClass, "max-w-full truncate text-foreground")}>
              {link.title}
            </EntityLink>
          ))}
          {session.link_count > session.link_preview.length ? <ContextLink to={href} className={factLinkClass}>{t("sessions.discovery.moreWork", { count: session.link_count - session.link_preview.length })}</ContextLink> : null}
        </div>
      ) : null}
    </li>
  );
}
