// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SmilePlus } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { TitleInput } from "@/components/ui/title-input";
import { cn } from "@/lib/utils";
import { useOptionalTemplateDraftContext } from "../hooks/TemplateDraftProvider";
import type { LoopTemplateProfile } from "../api/loop-templates";
import { firstGrapheme, TEMPLATE_EMOJI } from "../lib/emoji-catalog";

// The profile page's identity header (F9): the template's FACE, not a section.
//
// Every field here writes through the shell's one draft store, which is what
// lets the shell <h1> and this header show the same name with no refetch and
// no second lock token. `readOnly` is the store's own gate (system template or
// non-admin), so the affordances are absent rather than present-and-failing.

function EmojiPicker({
  value,
  onPick,
}: {
  value: string;
  onPick: (emoji: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  /** Uncommitted free-text; `null` means the field mirrors the stored value. */
  const [typed, setTyped] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Escape closes: the panel traps nothing, so the keyboard user's only other
  // exit is tabbing through ~48 buttons.
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <div className="relative">
      <button
        type="button"
        data-testid="loop-template-profile-emoji-trigger"
        aria-label={t("loopTemplates.profile.header.emojiPickerLabel")}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="rounded-[var(--radius-cap)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <EmojiAvatar emoji={value} interactive />
      </button>

      {open && (
        <div
          ref={panelRef}
          data-testid="loop-template-profile-emoji-picker"
          role="dialog"
          aria-label={t("loopTemplates.profile.header.emojiPickerLabel")}
          className="absolute left-0 top-full z-20 mt-[8px] w-[19rem] rounded-[var(--radius-cap)] border border-border bg-popover p-[12px] shadow-float"
        >
          <div className="grid grid-cols-8 gap-[4px]">
            {TEMPLATE_EMOJI.map((emoji) => (
              <button
                key={emoji}
                type="button"
                data-testid={`loop-template-profile-emoji-option-${emoji}`}
                aria-label={emoji}
                aria-pressed={emoji === value}
                onClick={() => {
                  onPick(emoji);
                  setOpen(false);
                }}
                className={cn(
                  "flex size-[30px] items-center justify-center rounded-[var(--radius-cap)] text-[17px] hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring pointer-coarse:size-[36px]",
                  emoji === value && "bg-surface-2 ring-1 ring-control",
                )}
              >
                {emoji}
              </button>
            ))}
          </div>
          <label className="mt-[12px] grid gap-[4px] text-fine font-semibold text-ink-2">
            {t("loopTemplates.profile.header.emojiCustomLabel")}
            <Input
              data-testid="loop-template-profile-emoji-custom"
              value={typed ?? value}
              // The field holds RAW text while it is being composed and only
              // caps to one grapheme on commit. Capping per keystroke would
              // make a ZWJ sequence unenterable: each code point of
              // 👩‍👩‍👧 arrives separately, and truncating after every one
              // throws away the very joiners that assemble the glyph.
              onChange={(event) => setTyped(event.target.value)}
              onBlur={() => {
                if (typed === null) return;
                onPick(firstGrapheme(typed));
                setTyped(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
          </label>
        </div>
      )}
    </div>
  );
}

function EmojiAvatar({
  emoji,
  interactive = false,
}: {
  emoji: string;
  interactive?: boolean;
}) {
  const { t } = useTranslation();

  return (
    <Avatar
      data-testid="loop-template-profile-emoji"
      // The emoji is the template's identity, not decoration, so it is
      // labelled rather than aria-hidden. AvatarFallback's uppercase tracking
      // and 0.68rem type would mangle the glyph, so this styles the surface
      // directly instead.
      role="img"
      aria-label={
        emoji
          ? `${t("loopTemplates.profile.header.emojiLabel")}: ${emoji}`
          : t("loopTemplates.profile.header.emojiFallback")
      }
      className={cn(
        "size-[44px] items-center justify-center rounded-[var(--radius-cap)] border border-border bg-surface-1 text-[24px] leading-none",
        interactive && "border-control transition-colors duration-150 hover:bg-surface-2",
      )}
    >
      {/* A face nobody chose is a drawn mark, not a glyph picked on their behalf. */}
      <span className="flex h-full w-full items-center justify-center">
        {emoji || <SmilePlus aria-hidden="true" className="size-[20px] text-muted-foreground" />}
      </span>
    </Avatar>
  );
}

export function LoopTemplateProfileHeader({
  fallbackName,
  fallbackProfile,
  tags,
}: {
  /** The server row's name, shown until the draft hydrates. */
  fallbackName: string;
  /** The relayed profile bag, for surfaces that have no draft store. */
  fallbackProfile: LoopTemplateProfile;
  tags: string[];
}) {
  const { t } = useTranslation();
  // The board dialog's profile SHEET reuses this body outside the detail
  // shell, where there is no template open to edit. No store means no write
  // path, which is exactly read-only — not a reason to crash the viewer.
  const store = useOptionalTemplateDraftContext();

  const name = store?.draft?.name ?? fallbackName;
  // The draft's bag is untyped (it round-trips whatever the server stored);
  // the relayed one is the typed read. Both are read through the same narrow
  // check, so an unexpected shape renders blank rather than "[object Object]".
  const profile: Record<string, unknown> =
    store?.draft?.profile ?? (fallbackProfile as Record<string, unknown>);
  const emoji = typeof profile.emoji === "string" ? profile.emoji : "";
  const tagline = typeof profile.tagline === "string" ? profile.tagline : "";
  const readOnly = store ? store.readOnly : true;
  const setField = store?.setField ?? (() => {});

  return (
    <div
      data-testid="loop-template-profile-header"
      className="flex flex-wrap items-start gap-x-[14px] gap-y-[10px] border-b border-border pb-[16px]"
    >
      {readOnly ? (
        <EmojiAvatar emoji={emoji} />
      ) : (
        <EmojiPicker
          value={emoji}
          onPick={(next) => setField("profile.emoji", next)}
        />
      )}

      <div className="grid min-w-0 flex-1 gap-y-[4px]">
        {readOnly ? (
          <>
            <p className="font-display text-section font-semibold tracking-[-0.005em] text-foreground">
              {name}
            </p>
            {tagline && (
              <p className="text-body text-ink-2">{tagline}</p>
            )}
          </>
        ) : (
          <>
            <TitleInput
              data-testid="loop-template-profile-name-input"
              aria-label={t("loopTemplates.detail.rename.label")}
              placeholder={t("loopTemplates.profile.header.namePlaceholder")}
              value={name}
              onChange={(event) => setField("name", event.target.value)}
            />
            <Input
              data-testid="loop-template-profile-tagline-input"
              aria-label={t("loopTemplates.profile.sections.who_am_i")}
              placeholder={t("loopTemplates.profile.header.taglinePlaceholder")}
              value={tagline}
              onChange={(event) =>
                setField("profile.tagline", event.target.value)
              }
              className="max-w-[44rem] text-body text-ink-2"
            />
          </>
        )}

        {tags.length > 0 && (
          <ul role="list" className="flex flex-wrap gap-x-[6px] pt-[2px] text-small text-ink-2">
            {tags.map((tag, index) => (
              <li key={tag}>
                {index > 0 && (
                  <span aria-hidden="true" className="mr-[6px] text-muted-foreground">
                    ·
                  </span>
                )}
                {tag}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
