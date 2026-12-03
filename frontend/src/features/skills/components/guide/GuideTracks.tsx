// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Bot,
  Download,
  FolderDown,
  Library,
  Lightbulb,
  Link2,
  Play,
  Save,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Board } from "@/types/kanban";
import { GuideFlowDiagram } from "./GuideFlowDiagram";
import { GuidePrompt } from "./GuidePrompt";
import { GuideText } from "./GuideText";
import type { GuidePromptValues } from "./prompt-values";

// Named *_CLASSES, not *_TEXT or *_TITLE: the hardcoded-copy guard reads
// those suffixes as product copy.
const BODY_CLASSES = "text-sm leading-6 text-muted-foreground";
const HEADING_CLASSES = "text-sm font-semibold text-foreground";

function GuideSteps({ children }: { children: ReactNode }) {
  return (
    // role="list": Safari drops list semantics from a list styled list-none,
    // and the position in the list is how a screen reader numbers the steps.
    <ol role="list" className="list-none gap-x-8 @3xl:columns-2">
      {children}
    </ol>
  );
}

function GuideStep({
  number,
  title,
  children,
}: {
  number: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="mb-5 flex break-inside-avoid gap-3">
      <span
        aria-hidden
        className="mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-primary/30 bg-primary/10 text-xs font-semibold tabular-nums text-primary"
      >
        {number}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <h3 className={cn(HEADING_CLASSES, "leading-6")}>{title}</h3>
        {children}
      </div>
    </li>
  );
}

function GuideNote({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-2">
      <h3 className={HEADING_CLASSES}>{title}</h3>
      {children}
    </div>
  );
}

function Body({ text, className }: { text: string; className?: string }) {
  return (
    <p className={cn(BODY_CLASSES, className)}>
      <GuideText text={text} />
    </p>
  );
}

const NOTES_GRID =
  "grid gap-x-8 gap-y-5 border-t border-border/60 pt-4 @3xl:grid-cols-2";

export function SessionsTrack({ values }: { values: GuidePromptValues }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <Body text={t("skills.guide.sessions.lead")} />
      <GuideFlowDiagram
        name={t("skills.guide.sessions.diagram.name")}
        description={t("skills.guide.sessions.diagram.description")}
        returnLabel={t("skills.guide.sessions.diagram.newVersion")}
        lastNodeNote={t("skills.guide.sessions.diagram.publishTag")}
        nodes={[
          { icon: Library, label: t("skills.guide.sessions.diagram.library") },
          { icon: Download, label: t("skills.guide.sessions.diagram.install") },
          { icon: Play, label: t("skills.guide.sessions.diagram.follow") },
          { icon: Save, label: t("skills.guide.sessions.diagram.save") },
        ]}
      />
      <GuideSteps>
        <GuideStep number={1} title={t("skills.guide.sessions.install.title")}>
          <Body text={t("skills.guide.sessions.install.body")} />
          <GuidePrompt promptKey="installBoard" values={values} />
          <Body text={t("skills.guide.sessions.install.allLead")} />
          <GuidePrompt promptKey="installAll" values={values} />
        </GuideStep>
        <GuideStep number={2} title={t("skills.guide.sessions.use.title")}>
          <Body
            text={t("skills.guide.sessions.use.body", { skill: values.skill })}
          />
        </GuideStep>
        <GuideStep number={3} title={t("skills.guide.sessions.save.title")}>
          <Body text={t("skills.guide.sessions.save.body")} />
          <GuidePrompt promptKey="saveFromThread" values={values} />
        </GuideStep>
        <GuideStep number={4} title={t("skills.guide.sessions.improve.title")}>
          <Body text={t("skills.guide.sessions.improve.body")} />
          <GuidePrompt promptKey="improve" values={values} />
        </GuideStep>
      </GuideSteps>
      <div className={NOTES_GRID}>
        <GuideNote title={t("skills.guide.sessions.onSave.title")}>
          <Body text={t("skills.guide.sessions.onSave.body")} />
        </GuideNote>
        <GuideNote title={t("skills.guide.sessions.import.title")}>
          <Body text={t("skills.guide.sessions.import.body")} />
          <GuidePrompt promptKey="import" values={values} />
          <Body text={t("skills.guide.sessions.import.after")} />
        </GuideNote>
      </div>
      <Body
        text={t("skills.guide.sessions.restoreNote")}
        className="text-xs leading-5"
      />
    </div>
  );
}

const BIND_LINK = cn(
  buttonVariants({ variant: "outline", size: "sm" }),
  "self-start",
);

export function RunsTrack({
  workspaceSlug,
  boards,
  values,
}: {
  workspaceSlug: string;
  boards: Board[] | undefined;
  values: GuidePromptValues;
}) {
  const { t } = useTranslation();
  // Board settings are a dialog on the board page, so the closest a link can
  // land is that page; only with exactly one board is it clear which.
  const onlyBoard = boards?.length === 1 ? boards[0] : undefined;

  return (
    <div className="space-y-4">
      <Body text={t("skills.guide.runs.lead")} />
      <GuideFlowDiagram
        name={t("skills.guide.runs.diagram.name")}
        description={t("skills.guide.runs.diagram.description")}
        returnLabel={t("skills.guide.runs.diagram.nextRun")}
        nodes={[
          { icon: Link2, label: t("skills.guide.runs.diagram.bind") },
          { icon: FolderDown, label: t("skills.guide.runs.diagram.copy") },
          { icon: Bot, label: t("skills.guide.runs.diagram.work") },
          { icon: Lightbulb, label: t("skills.guide.runs.diagram.propose") },
          {
            icon: ShieldCheck,
            label: t("skills.guide.runs.diagram.approve"),
            needsPerson: true,
          },
        ]}
      />
      <GuideSteps>
        <GuideStep number={1} title={t("skills.guide.runs.bind.title")}>
          <Body text={t("skills.guide.runs.bind.body")} />
          {onlyBoard ? (
            <Link
              to={`/${workspaceSlug}/boards/${onlyBoard.slug ?? onlyBoard.id}`}
              className={BIND_LINK}
            >
              <Settings2 aria-hidden />
              {t("skills.guide.runs.bind.action")}
            </Link>
          ) : (
            <Link to={`/${workspaceSlug}/boards`} className={BIND_LINK}>
              {t("skills.guide.runs.bind.boards")}
              <ArrowRight aria-hidden />
            </Link>
          )}
        </GuideStep>
        <GuideStep number={2} title={t("skills.guide.runs.install.title")}>
          <Body text={t("skills.guide.runs.install.body")} />
        </GuideStep>
        <GuideStep number={3} title={t("skills.guide.runs.propose.title")}>
          <Body text={t("skills.guide.runs.propose.body")} />
        </GuideStep>
        <GuideStep number={4} title={t("skills.guide.runs.approve.title")}>
          <Body text={t("skills.guide.runs.approve.body")} />
        </GuideStep>
      </GuideSteps>
      <div className={NOTES_GRID}>
        <GuideNote title={t("skills.guide.runs.loop.title")}>
          <Body text={t("skills.guide.runs.loop.body")} />
        </GuideNote>
        <div className="min-w-0 space-y-2">
          <Body text={t("skills.guide.runs.cardInstructionLead")} />
          <GuidePrompt promptKey="cardInstruction" values={values} />
        </div>
      </div>
    </div>
  );
}
