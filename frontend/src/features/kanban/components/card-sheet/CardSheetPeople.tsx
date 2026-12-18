// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useId, useRef, useState, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { CircleHelp, UserPlus, X } from "lucide-react";
import { useAddParticipant, useRemoveParticipant } from "../../api/use-cards";
import { useMembers } from "@/features/members/api/use-members";
import { Button } from "@/components/ui/button";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { sheetGroupHeading, sheetIconButton, sheetLink, sheetMarginGroup, sheetMarginLabel } from "./sheet-styles";
import type { Card, CardParticipant } from "@/types/kanban";

interface Props {
  card: Card;
  slug: string;
  boardId: string;
  /** False while frozen or while only the board's excerpt of the card is loaded. */
  canEdit: boolean;
  fieldId: (name: string) => string;
  groupRef: Ref<HTMLDivElement>;
}

const ROLE_ORDER = ["hero", "helper", "stakeholder", "viewer"];

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").toUpperCase().slice(0, 2);
}

export function CardSheetPeople({ card, slug, boardId, canEdit, fieldId, groupRef }: Props) {
  const { t } = useTranslation();
  const headingId = useId();
  const { data: members } = useMembers(slug);
  const addParticipant = useAddParticipant(slug, boardId);
  const removeParticipant = useRemoveParticipant(slug, boardId);
  const [adding, setAdding] = useState(false);
  const [newUserId, setNewUserId] = useState("");
  const [newRole, setNewRole] = useState("");
  // After a successful add the two Selects clear and this button disables; without the ref the
  // browser would drop focus to <body>, breaking keyboard flow.
  const addButton = useRef<HTMLButtonElement>(null);
  const memberTrigger = useRef<HTMLButtonElement>(null);
  // The opened form takes focus only when a person opened it, and only once it is unhidden.
  const focusMemberOnOpen = useRef(false);
  useEffect(() => {
    if (!adding || !focusMemberOnOpen.current) return;
    focusMemberOnOpen.current = false;
    memberTrigger.current?.focus();
  }, [adding]);
  const people = [...(card.participants ?? [])].sort(
    (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role),
  );

  function add() {
    if (!newUserId || !newRole) return;
    addParticipant.mutate(
      { cardId: card.id, user_id: newUserId, role: newRole },
      {
        onSuccess: () => {
          setNewUserId("");
          setNewRole("");
          addButton.current?.focus();
        },
      },
    );
  }

  return (
    <div ref={groupRef} tabIndex={-1} role="group" aria-labelledby={headingId} className={`${sheetMarginGroup} rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring`}>
      {/* On a phone each person's row is 44px tall, so the label drops to meet the first name. */}
      <div className={`${sheetMarginLabel} flex items-center gap-[6px] max-sm:@max-[40rem]:pt-[12px]`}>
        {/* The glossary's word: this group lists every participant, observers included, and
            "Responsable" names the assignee. */}
        <h3 id={headingId} className={sheetGroupHeading}>{t("cards.participants")}</h3>
        <RichTooltip i18nKey="kanban.participantRole" side="top">
          <CircleHelp aria-hidden className="size-[14px] text-muted-foreground" />
          <span className="sr-only">{t("cards.sheet.aboutRoles")}</span>
        </RichTooltip>
      </div>
      <div className="min-w-0">
        {people.length === 0 ? (
          <p className="text-small text-muted-foreground">{t("cards.noParticipants")}</p>
        ) : (
          <ul role="list" className="grid grid-cols-[minmax(0,1fr)] gap-[2px]">
            {people.map((person) => (
              <PersonRow
                key={person.user_id}
                person={person}
                removeDisabled={!canEdit}
                onRemove={() => removeParticipant.mutate({ cardId: card.id, userId: person.user_id })}
              />
            ))}
          </ul>
        )}
        <button
          type="button"
          className={`${sheetLink} mt-[8px] text-small max-sm:inline-flex max-sm:min-h-[44px] max-sm:items-center`}
          aria-expanded={adding}
          aria-controls={fieldId("participant-form")}
          hidden={adding}
          disabled={!canEdit}
          onClick={() => {
            focusMemberOnOpen.current = true;
            setAdding(true);
          }}
        >
          {t("cards.sheet.addPerson")}
        </button>
        <div id={fieldId("participant-form")} hidden={!adding} className="mt-[8px] grid gap-[8px]">
          <Select value={newUserId} onValueChange={setNewUserId}>
            <SelectTrigger ref={memberTrigger} id={fieldId("participant-member")} aria-label={t("cards.sheet.memberField")}>
              <SelectValue placeholder={t("cards.selectMember")}>
                {members?.find((member) => member.user_id === newUserId)?.name ||
                  members?.find((member) => member.user_id === newUserId)?.email}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {members
                ?.filter((member) => !card.participants?.some((person) => person.user_id === member.user_id))
                .map((member) => (
                  <SelectItem key={member.user_id} value={member.user_id}>
                    {member.name || member.email}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <div className="flex gap-[8px]">
            <Select value={newRole} onValueChange={setNewRole} className="min-w-0 flex-1">
              <SelectTrigger id={fieldId("participant-role")} aria-label={t("cards.rolePlaceholder")} className="w-full">
                <SelectValue placeholder={t("cards.sheet.chooseRole")}>{newRole ? t(`cards.roles.${newRole}`) : null}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="hero">{t("cards.roles.hero")}</SelectItem>
                <SelectItem value="viewer">{t("cards.roles.viewer")}</SelectItem>
                <SelectItem value="stakeholder">{t("cards.roles.stakeholder")}</SelectItem>
                <SelectItem value="helper">{t("cards.roles.helper")}</SelectItem>
              </SelectContent>
            </Select>
            <Button
              ref={addButton}
              variant="outline"
              size="icon"
              className="max-sm:size-[44px]"
              aria-label={t("a11y.card.addParticipant")}
              disabled={!newUserId || !newRole || addParticipant.isPending || !canEdit}
              onClick={add}
            >
              <UserPlus aria-hidden className="size-[16px]" />
            </Button>
          </div>
          <button
            type="button"
            className={`${sheetLink} justify-self-start text-small max-sm:inline-flex max-sm:min-h-[44px] max-sm:items-center`}
            onClick={() => setAdding(false)}
          >
            {t("cards.sheet.closeAddPerson")}
          </button>
        </div>
      </div>
    </div>
  );
}

function PersonRow({ person, removeDisabled, onRemove }: {
  person: CardParticipant;
  removeDisabled: boolean;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const name = person.agent?.name || person.user.name || person.user.email;
  const isAgent = person.agent_id != null;
  return (
    <li className="flex min-h-[28px] items-center gap-[8px] text-small">
      {/* Agents are marked by shape (a square with initials in the data face), people by a round avatar. */}
      {isAgent ? (
        <span aria-hidden className="inline-grid size-[24px] shrink-0 place-items-center rounded-[2px] font-data text-fine text-ink-2 ring-1 ring-control ring-inset">
          {initials(name)}
        </span>
      ) : person.user.avatar_url ? (
        <img src={person.user.avatar_url} alt="" className="size-[24px] shrink-0 rounded-full object-cover" />
      ) : (
        <span aria-hidden className="inline-grid size-[24px] shrink-0 place-items-center rounded-full bg-surface-3 text-fine font-bold text-foreground">
          {initials(name)}
        </span>
      )}
      {/* A long name or an address wraps inside the margin rather than pushing the row past it. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-[6px]">
        <span className="min-w-0 text-foreground [overflow-wrap:anywhere]">{name}</span>
        <span className="text-ink-2">{t(`cards.roles.${person.role}`)}</span>
      </span>
      <button
        type="button"
        className={cn(sheetIconButton, "text-muted-foreground sm:size-[24px]")}
        aria-label={t("a11y.card.removeParticipant")}
        disabled={removeDisabled}
        onClick={onRemove}
      >
        <X aria-hidden className="size-[14px]" />
      </button>
    </li>
  );
}
