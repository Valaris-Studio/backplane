// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Kanban,
  MessageSquare,
  StickyNote,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  checklistCollapsedKey,
  dispatchChecklistCollapse,
  readFlag,
  welcomeSeenKey,
  writeFlag,
} from "../utils/onboarding-storage";

interface WelcomeModalProps {
  slug: string;
  /**
   * The workspace's board count, or undefined while unknown (summary loading
   * or failed). Only a KNOWN-empty workspace (=== 0) may trigger the welcome —
   * treating "unknown" as "empty" would flash the one-time modal at joiners of
   * a populated workspace on a transient error, then mark it seen forever.
   */
  boardCount: number | undefined;
}

const FEATURE_GLYPHS: { icon: LucideIcon; labelKey: string }[] = [
  { icon: Kanban, labelKey: "onboarding.welcome.glyphBoards" },
  { icon: StickyNote, labelKey: "onboarding.welcome.glyphNotes" },
  { icon: MessageSquare, labelKey: "onboarding.welcome.glyphChannels" },
  { icon: Users, labelKey: "onboarding.welcome.glyphMembers" },
];

export function WelcomeModal({ slug, boardCount }: WelcomeModalProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  // One-time trigger: a KNOWN-boardless workspace whose welcome was never
  // seen. Joiners of an already-populated workspace never qualify, and an
  // unknown count (undefined) never opens.
  useEffect(() => {
    setOpen(boardCount === 0 && !readFlag(welcomeSeenKey(slug)));
  }, [slug, boardCount]);

  // EVERY close path marks the welcome seen — it never shows twice. Only the
  // explore CTA additionally collapses the checklist (which stays available).
  function close(collapseChecklist: boolean) {
    writeFlag(welcomeSeenKey(slug), true);
    if (collapseChecklist) {
      writeFlag(checklistCollapsedKey(slug), true);
      dispatchChecklistCollapse(slug);
    }
    setOpen(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close(false);
      }}
    >
      {/* The shared DialogContent deliberately omits role="dialog"; add it
          here so the one-time welcome is announced as a dialog. */}
      <DialogContent role="dialog" aria-modal="true" className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("onboarding.welcome.title")}</DialogTitle>
          <DialogDescription>{t("onboarding.welcome.subtitle")}</DialogDescription>
        </DialogHeader>

        <ul role="list" className="grid grid-cols-1 gap-x-[24px] sm:grid-cols-2">
          {FEATURE_GLYPHS.map(({ icon: Icon, labelKey }) => (
            <li
              key={labelKey}
              className="flex min-h-[40px] items-center gap-[10px] border-b border-border"
            >
              <Icon className="size-[16px] shrink-0 text-ink-2" aria-hidden="true" />
              <span className="text-body font-medium text-foreground">
                {t(labelKey)}
              </span>
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap items-center gap-[8px] text-fine text-ink-2">
          <Badge variant="outline">{t("onboarding.experimentalBadge")}</Badge>
          {t("onboarding.welcome.runnerFootnote")}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => close(true)}>
            {t("onboarding.welcome.exploreAction")}
          </Button>
          <Button onClick={() => close(false)}>
            {t("onboarding.welcome.setUpAction")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
