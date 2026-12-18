// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Row } from "@/components/signal";
import { ContextLink } from "@/components/shared/ContextLink";
import { EntityLink } from "@/components/shared/EntityLink";
import { buildEntityLink } from "@/lib/entity-link";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import type { OwnerSession } from "@/types/owner-session";
import { SessionStateBadge } from "./SessionStateBadge";
import { WithheldTitleGlyph } from "./SessionTitle";

export function OwnerSessionRow({ session }: { session: OwnerSession }) {
  const { t } = useTranslation();
  const title = session.title || (session.coverage === "usage_only"
    ? t("sessions.row.usageOnlyTitle", { agent: session.harness_display_name })
    : t("sessions.row.titleWithheldNoFolder"));
  const href = buildEntityLink({ type: "session", slug: session.workspace_slug, id: session.id })!.href;
  const lastActivityExact = formatExactDateTime(session.last_event_at);
  const linkClass = "rounded-sm text-ink-2 underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:text-foreground hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <Row id={`owner-session-${session.id}`} data-return-anchor className="min-w-0 gap-x-[24px] gap-y-[6px] py-[11px] sm:grid-cols-[minmax(0,1fr)_minmax(10rem,0.6fr)] lg:grid-cols-[minmax(0,1.3fr)_minmax(10rem,0.7fr)_minmax(10rem,0.7fr)]">
      <div className="min-w-0 space-y-1">
        <ContextLink id={`owner-session-link-${session.id}`} to={href} className="flex min-w-0 items-start gap-1.5 rounded-sm text-row font-semibold text-foreground decoration-control underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {!session.title && session.coverage !== "usage_only" ? <WithheldTitleGlyph /> : null}
          <span className="line-clamp-2 break-words">{title}</span>
        </ContextLink>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] leading-[18px] text-ink-2">
          <SessionStateBadge session={{ ...session, coverage: session.coverage ?? "empty" }} />
          <span>{session.harness_display_name}</span>
          {session.child_count > 0 ? <span>{t("sessions.discovery.subagents", { count: session.child_count })}</span> : null}
          <time dateTime={session.last_event_at} title={lastActivityExact}>
            <span aria-hidden="true">{t("sessions.discovery.lastActivity", { time: formatWhen(session.last_event_at) })}</span>
            <span className="sr-only">{t("sessions.discovery.lastActivity", { time: lastActivityExact })}</span>
          </time>
        </div>
      </div>
      <div className="flex min-w-0 flex-col items-start gap-1 text-[13px] leading-5">
        <EntityLink type="workspace" slug={session.workspace_slug} className={linkClass}>{session.workspace_name}</EntityLink>
        {session.board_id && session.board_name ? <EntityLink type="board" slug={session.workspace_slug} id={session.board_id} className={linkClass}>{session.board_name}</EntityLink> : null}
        {session.repository ? <span className="max-w-full truncate font-data text-figure text-ink-2" title={session.repository}>{session.repository}</span> : null}
        {session.branch ? <span className="max-w-full truncate font-data text-figure text-ink-2" title={session.branch}>{session.branch}</span> : null}
      </div>
      {session.link_preview.length ? (
        <div className="flex min-w-0 flex-col items-start gap-1 text-[13px] leading-5 sm:col-span-2 lg:col-span-1">
          {session.link_preview.map((link) => (
            <EntityLink key={`${link.entity_type}-${link.entity_id}`} type={link.entity_type} id={link.entity_id} slug={link.workspace_slug} boardId={link.board_id ?? undefined} className={`${linkClass} line-clamp-2 break-words`}>
              {link.title}
            </EntityLink>
          ))}
          {session.link_count > session.link_preview.length ? <ContextLink to={href} className={linkClass}>{t("sessions.discovery.moreWork", { count: session.link_count - session.link_preview.length })}</ContextLink> : null}
        </div>
      ) : null}
    </Row>
  );
}
