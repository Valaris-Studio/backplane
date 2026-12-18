// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AudioWaveform, Link2, Lock, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { readFlag, writeFlag } from "@/features/dashboard/utils/onboarding-storage";
import { useCompanionEnabled } from "../api/use-sessions";
import { useCompanionDevices } from "../api/use-linked-sessions";
import { GetCompanion } from "./GetCompanion";

// Per browser, not per workspace: the announcement is about the person's own
// computers, so seeing it in one workspace answers it for all of them.
export const COMPANION_ANNOUNCEMENT_SEEN_KEY = "valaris:companionAnnouncement:seen";

const HIGHLIGHTS: { icon: LucideIcon; titleKey: string; bodyKey: string }[] = [
  { icon: AudioWaveform, titleKey: "sessions.announcement.captureTitle", bodyKey: "sessions.announcement.captureBody" },
  { icon: Link2, titleKey: "sessions.announcement.linkedTitle", bodyKey: "sessions.announcement.linkedBody" },
  { icon: Lock, titleKey: "sessions.announcement.privateTitle", bodyKey: "sessions.announcement.privateBody" },
];

interface CompanionAnnouncementProps {
  // undefined while unknown. Only a KNOWN-established workspace qualifies: an
  // empty one belongs to the welcome modal, and the two must never stack.
  boardCount: number | undefined;
}

export function CompanionAnnouncement({ boardCount }: CompanionAnnouncementProps) {
  const { t } = useTranslation();
  const companionEnabled = useCompanionEnabled() === true;
  const [seen, setSeen] = useState(() => readFlag(COMPANION_ANNOUNCEMENT_SEEN_KEY));
  const eligible = companionEnabled && !!boardCount && !seen;
  const devices = useCompanionDevices(eligible);
  // A failed or unknown device answer never opens it: a person who already
  // runs Companion must not be told about it on a transient error.
  const hasNoPairedComputer = devices.isSuccess && !devices.data.some((device) => !device.revoked_at);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (eligible && hasNoPairedComputer) setOpen(true);
  }, [eligible, hasNoPairedComputer]);

  // EVERY close path marks it seen, so it shows at most once.
  function close() {
    writeFlag(COMPANION_ANNOUNCEMENT_SEEN_KEY, true);
    setSeen(true);
    setOpen(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      {/* The shared DialogContent omits role="dialog"; add it so the
          announcement is announced as a dialog. */}
      <DialogContent role="dialog" aria-modal="true" className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("sessions.announcement.title")}</DialogTitle>
          <DialogDescription>{t("sessions.announcement.description")}</DialogDescription>
        </DialogHeader>

        {/* Rows on fine rules: each highlight is a line of words, its icon a small glyph beside it. */}
        <ul role="list" className="grid border-t border-border">
          {HIGHLIGHTS.map(({ icon: Icon, titleKey, bodyKey }) => (
            <li key={titleKey} className="flex items-start gap-[10px] border-b border-border py-[10px]">
              <Icon aria-hidden className="mt-[2px] size-4 shrink-0 text-ink-2" />
              <span>
                <span className="block text-body font-semibold text-foreground">{t(titleKey)}</span>
                <span className="block text-small text-ink-2">{t(bodyKey)}</span>
              </span>
            </li>
          ))}
        </ul>

        {/* Getting Companion happens right here; taking any of its links
            answers the announcement. */}
        <GetCompanion onTake={close} />

        <DialogFooter>
          <Button variant="ghost" onClick={close}>
            {t("sessions.announcement.notNow")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
