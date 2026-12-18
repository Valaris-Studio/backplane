// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { Figure, Prose } from "@/components/signal";
import { TemplateWhen } from "./TemplateWhen";
import { useLoopTemplateProfile } from "../hooks/useLoopTemplateDetail";
import { LoopTemplateProfileHeader } from "./LoopTemplateProfileHeader";
import {
  groupTools,
  TOOL_GROUP_ORDER,
  type ToolGroup,
} from "../lib/tool-groups";
import type {
  LoopTemplateProfile,
  LoopTemplateProfileRead,
} from "../api/loop-templates";

// The "profile page" body (spec §2.3/§5.1): who am I, what I do, when (not) to
// use me, what I need, my knobs, how I end/learn, and how I have DONE.
//
// Everything on this page is RELAYED from the endpoint. The frontend owns
// layout and section LABELS only (no prose lives here), so a template that
// rewrites its own profile needs no UI change.
//
// The written profile reads on the paper; the computed facts sit in its margin.
// The layout answers to its container, not the viewport, because the board's
// profile sheet mounts this same body in a narrow column.

// Prose sections in the order the spec tells the story. `kind` decides the
// renderer; there is no per-section component, so adding a section to the
// stored profile is one row here.
const PROSE_SECTIONS: {
  key: keyof LoopTemplateProfile;
  kind: "text" | "list";
}[] = [
  { key: "what_i_do", kind: "list" },
  { key: "when_to_use", kind: "text" },
  { key: "when_not_to_use", kind: "text" },
  { key: "needs_from_board", kind: "text" },
  { key: "needs_from_runner", kind: "text" },
  { key: "how_i_end", kind: "text" },
  { key: "how_i_learn", kind: "text" },
];

const MACHINE_KEY = "font-data text-figure text-foreground";

interface WrittenSection {
  key: keyof LoopTemplateProfile;
  kind: "text" | "list";
  steps: string[];
  text: string;
}

function writtenSections(profile: LoopTemplateProfile): WrittenSection[] {
  return PROSE_SECTIONS.flatMap(({ key, kind }): WrittenSection[] => {
    const value = profile[key];
    // An unwritten section is HIDDEN, not rendered as a blank heading, and an
    // empty array counts as unwritten, not as an empty list.
    if (kind === "list") {
      const steps = Array.isArray(value) ? value.map(String) : [];
      return steps.length > 0 ? [{ key, kind, steps, text: "" }] : [];
    }
    const text = typeof value === "string" ? value.trim() : "";
    return text ? [{ key, kind, steps: [], text }] : [];
  });
}

// Splitting on a capture group keeps the delimiters' contents at the odd
// indexes, so every odd part was written between backticks.
const INLINE_CODE = /`([^`\n]+)`/;

function WithInlineCode({ text }: { text: string }) {
  return (
    <>
      {text.split(INLINE_CODE).map((part, index) =>
        index % 2 === 1 ? <code key={index}>{part}</code> : part,
      )}
    </>
  );
}

function WrittenProfile({ profile }: { profile: LoopTemplateProfile }) {
  const { t } = useTranslation();
  const sections = writtenSections(profile);

  if (sections.length === 0) {
    return (
      <p
        data-testid="loop-template-profile-unwritten"
        className="text-body text-ink-2"
      >
        {t("loopTemplates.profile.unwritten")}
      </p>
    );
  }

  return (
    <div className="grid gap-y-[28px]">
      {sections.map(({ key, kind, steps, text }) => (
        <section
          key={key}
          data-testid={`loop-template-profile-section-${key}`}
          aria-labelledby={`loop-template-profile-${key}`}
        >
          <h2
            id={`loop-template-profile-${key}`}
            className="mb-[8px] font-display text-[20px]/[26px] font-semibold tracking-[-0.005em] text-foreground"
          >
            {t(`loopTemplates.profile.sections.${key}`)}
          </h2>
          <Prose>
            {kind === "list" ? (
              <ol>
                {steps.map((step) => (
                  <li key={step}>
                    <WithInlineCode text={step} />
                  </li>
                ))}
              </ol>
            ) : (
              <p className="whitespace-pre-line">
                <WithInlineCode text={text} />
              </p>
            )}
          </Prose>
        </section>
      ))}
    </div>
  );
}

function MarginGroup({
  testId,
  title,
  children,
}: {
  testId: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section data-testid={testId} className="min-w-0">
      <h2 className="mb-[8px] font-sans text-[12.5px]/[18px] font-bold text-ink-2">{title}</h2>
      {children}
    </section>
  );
}

function FactRows({ children }: { children: ReactNode }) {
  return <dl className="grid">{children}</dl>;
}

function FactRow({
  testId,
  term,
  children,
}: {
  testId?: string;
  term: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      className="flex min-h-[30px] items-baseline justify-between gap-[12px] border-b border-border py-[5px] text-small"
    >
      <dt className="min-w-0 text-ink-2">{term}</dt>
      <dd className="shrink-0 text-right">{children}</dd>
    </div>
  );
}

function TrackRecord({ profile }: { profile: LoopTemplateProfileRead }) {
  const { t } = useTranslation();
  const record = profile.track_record;
  const title = t("loopTemplates.profile.sections.track_record");

  // "Has it ever run?" is ITERATIONS, not boards_using: a board can be bound
  // to a template that has never executed a single iteration.
  if (record.iterations === 0) {
    return (
      <MarginGroup testId="loop-template-track-record-empty" title={title}>
        <p className="text-small text-ink-2">
          {t("loopTemplates.profile.trackRecord.empty")}
        </p>
      </MarginGroup>
    );
  }

  const outcomes = Object.entries(record.outcomes).filter(([, count]) => count > 0);

  return (
    <MarginGroup testId="loop-template-track-record" title={title}>
      <FactRows>
        <FactRow term={t("loopTemplates.profile.trackRecord.iterations")}>
          <Figure className={MACHINE_KEY}>{record.iterations}</Figure>
        </FactRow>
        <FactRow term={t("loopTemplates.profile.trackRecord.boardsUsing")}>
          <Figure className={MACHINE_KEY}>{profile.boards_using}</Figure>
        </FactRow>
        <FactRow term={t("loopTemplates.profile.trackRecord.spend")}>
          <Figure className={MACHINE_KEY}>{record.spent_usd}</Figure>
        </FactRow>
        <FactRow term={t("loopTemplates.profile.trackRecord.selfTerminations")}>
          <Figure className={MACHINE_KEY}>{record.self_terminations}</Figure>
        </FactRow>
        {outcomes.map(([outcome, count]) => (
          <FactRow
            key={outcome}
            term={t(`loopTemplates.profile.outcomes.${outcome}`, {
              defaultValue: outcome,
            })}
          >
            <Figure className={MACHINE_KEY}>{count}</Figure>
          </FactRow>
        ))}
      </FactRows>
      {record.last_used_at && (
        <p className="mt-[8px] text-small text-ink-2">
          <TemplateWhen
            at={record.last_used_at}
            phrase={(when) => t("loopTemplates.profile.trackRecord.lastUsed", { when })}
          />
        </p>
      )}
    </MarginGroup>
  );
}

function Rails({ rails }: { rails: Record<string, unknown> }) {
  const { t } = useTranslation();
  const entries = Object.entries(rails);
  if (entries.length === 0) return null;

  return (
    <MarginGroup
      testId="loop-template-rails"
      title={t("loopTemplates.profile.sections.rails")}
    >
      <FactRows>
        {entries.map(([rail, value]) => (
          <FactRow
            key={rail}
            testId={`loop-template-rail-${rail}`}
            term={
              <RichTooltip i18nKey={`loopTemplates.rails.${rail}`} side="right">
                <span className="cursor-help font-data text-figure text-foreground underline decoration-control decoration-dotted underline-offset-4">
                  {rail}
                </span>
              </RichTooltip>
            }
          >
            <Figure className={MACHINE_KEY}>{String(value)}</Figure>
          </FactRow>
        ))}
      </FactRows>
    </MarginGroup>
  );
}

function Tools({ tools }: { tools: string[] }) {
  const { t } = useTranslation();
  if (tools.length === 0) return null;
  const grouped = groupTools(tools);

  return (
    <MarginGroup
      testId="loop-template-tools"
      title={t("loopTemplates.profile.sections.tools")}
    >
      <div className="grid gap-y-[10px]">
        {TOOL_GROUP_ORDER.filter((group) => grouped[group].length > 0).map(
          (group: ToolGroup) => (
            <div key={group} data-testid={`loop-template-tool-group-${group}`}>
              <p className="text-small font-semibold text-foreground">
                {t(`loopTemplates.profile.toolGroups.${group}`)}
              </p>
              <ul role="list" className="mt-[2px] flex flex-wrap gap-x-[12px] gap-y-[2px]">
                {grouped[group].map((tool) => (
                  <li key={tool} className={MACHINE_KEY}>
                    {tool}
                  </li>
                ))}
              </ul>
            </div>
          ),
        )}
      </div>
    </MarginGroup>
  );
}

function contractValueText(value: unknown): string {
  if (Array.isArray(value)) return value.map(contractValueText).join(", ");
  if (value !== null && typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function SetupContract({ contract }: { contract: Record<string, unknown> }) {
  const { t } = useTranslation();
  const entries = Object.entries(contract);
  if (entries.length === 0) return null;

  return (
    <MarginGroup
      testId="loop-template-setup-contract"
      title={t("loopTemplates.profile.sections.setup_contract")}
    >
      <dl className="grid gap-y-[6px]">
        {entries.map(([requirement, value]) => {
          const shown = contractValueText(value);
          return (
            <div key={requirement} className="grid">
              <dt className={MACHINE_KEY}>{requirement}</dt>
              {/* A requirement reads as a machine value; a note someone wrote reads as text. */}
              <dd
                className={
                  /\s/.test(shown) && !Array.isArray(value)
                    ? "text-small text-ink-2"
                    : "font-data text-figure text-ink-2"
                }
              >
                {shown}
              </dd>
            </div>
          );
        })}
      </dl>
    </MarginGroup>
  );
}

export function LoopTemplateProfileTab({
  slug,
  templateRef,
}: {
  slug: string;
  templateRef: string;
}) {
  const { t } = useTranslation();
  const { data: profile, isLoading } = useLoopTemplateProfile(
    slug,
    templateRef,
  );

  if (isLoading || !profile) {
    return (
      <SkeletonRegion className="grid gap-[12px]">
        <div data-testid="loop-template-profile-loading" className="grid gap-[12px]">
          <Skeleton className="h-[40px] w-[20rem] max-w-full" />
          <Skeleton className="h-[220px] w-full max-w-[700px]" />
        </div>
      </SkeletonRegion>
    );
  }

  const stored = profile.profile ?? {};

  return (
    <div className="@container grid gap-y-[20px]">
      {/* Identity comes from the DRAFT (editable, live); every section below
          is RELAYED from the profile endpoint, which computes rails, tools,
          the setup contract and the track record the draft never carries. */}
      <LoopTemplateProfileHeader
        fallbackName={profile.name}
        fallbackProfile={stored}
        tags={stored.tags ?? []}
      />

      <div
        data-testid="loop-template-profile-sections"
        className="grid items-start gap-x-[56px] gap-y-[32px] @min-[56rem]:grid-cols-[minmax(0,700px)_minmax(0,280px)]"
      >
        <article className="min-w-0 rounded-[var(--radius-cap)] bg-paper px-[20px] pt-[28px] pb-[32px] text-foreground shadow-[0_1px_0_var(--color-paper-rule)] @min-[34rem]:px-[40px] @min-[34rem]:pt-[36px] @min-[34rem]:pb-[40px]">
          <WrittenProfile profile={stored} />
        </article>

        <aside
          aria-label={t("loopTemplates.profile.factsLabel")}
          className="grid min-w-0 content-start gap-y-[28px] @min-[56rem]:pt-[8px]"
        >
          <TrackRecord profile={profile} />
          <Rails rails={profile.rails_defaults} />
          <Tools tools={profile.tools} />
          <SetupContract contract={profile.setup_contract} />

          {profile.slots.length > 0 && (
            <MarginGroup
              testId="loop-template-slots"
              title={t("loopTemplates.profile.sections.slots")}
            >
              <p data-testid="loop-template-slot-count" className="text-small text-ink-2">
                {t("loopTemplates.profile.slotCount", {
                  count: profile.slots.length,
                })}{" "}
                <Link
                  className="rounded-sm font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  to={`/${slug}/runner/loops/${templateRef}/slots`}
                >
                  {t("loopTemplates.profile.viewSlots")}
                </Link>
              </p>
            </MarginGroup>
          )}
        </aside>
      </div>
    </div>
  );
}
