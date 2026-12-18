// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { TFunction } from "i18next";
import type { Activity } from "@/types/activity";
import { formatList, formatNumber } from "@/lib/format";
import activityMessageContract from "../activity-message-contract.json";

type ActivityMessageKey = keyof typeof activityMessageContract;
type ParamType = "string" | "number" | "boolean" | "nullable_string" | "string_array";
type InterpolationValue = string | number | boolean | null;

export const ACTIVITY_MESSAGE_KEYS = Object.keys(
  activityMessageContract,
) as ActivityMessageKey[];

function isActivityMessageKey(key: string): key is ActivityMessageKey {
  return Object.hasOwn(activityMessageContract, key);
}

function matchesType(value: unknown, type: ParamType): boolean {
  switch (type) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "nullable_string":
      return value === null || typeof value === "string";
    case "string_array":
      return Array.isArray(value) && value.every((item) => typeof item === "string");
  }
}

// Role keys the backend sends, named in the reader's language from the catalogs the
// members page and the card sheet already use.
const ROLE_CATALOG: Partial<Record<ActivityMessageKey, Record<string, string>>> = {
  "activity.member.added": { role: "members.roles" },
  "activity.member.added_with_initial_password": { role: "members.roles" },
  "activity.member.role_changed": { role: "members.roles", previous_role: "members.roles" },
  "activity.card.participant_added": { role: "cards.roles" },
};

// Changed fields arrive as schema keys ("pinned", "due_date"). Each is named in the
// reader's language; a key the catalog does not know counts as "other fields" rather
// than putting an English token inside the sentence.
function changedFieldNames(fields: string[], t: TFunction): string {
  const named = fields.flatMap((field) => {
    const label = t(`activity.fields.${field}`, { defaultValue: "" });
    return label ? [label] : [];
  });
  return formatList(named.length < fields.length ? [...named, t("activity.otherFields")] : named);
}

function roleName(catalog: string, role: string, t: TFunction): string {
  return t(`${catalog}.${role}`, { defaultValue: role }).toLocaleLowerCase();
}

type MarkValue = (name: string, value: string) => string;

function interpolationParams(
  activity: Activity,
  key: ActivityMessageKey,
  t: TFunction,
  markValue: MarkValue,
): Record<string, InterpolationValue> | null {
  const rawParams = activity.message_params;
  if (!rawParams) return null;

  const contract = activityMessageContract[key];
  const roleCatalog = ROLE_CATALOG[key] ?? {};
  const params: Record<string, InterpolationValue> = {};
  for (const [name, type] of Object.entries(contract.params)) {
    const value = rawParams[name];
    if (!matchesType(value, type as ParamType)) return null;

    if (type === "string_array") {
      params[name] = name === "fields" ? changedFieldNames(value as string[], t) : (value as string[]).join(", ");
    } else if (type === "number") {
      params[name] = formatNumber(value as number);
    } else if (typeof value === "string") {
      const catalog = roleCatalog[name];
      params[name] = markValue(name, catalog ? roleName(catalog, value, t) : value);
    } else {
      params[name] = value as InterpolationValue;
    }
  }

  if (
    key === "activity.card.moved" &&
    params.from_column_known === false
  ) {
    params.from_column_name = markValue("from_column_name", t("timeline.unknownColumn"));
  }

  return params;
}

// The localized sentence, or null when the record must fall back to its stored summary.
function resolveMessage(activity: Activity, t: TFunction, markValue: MarkValue): string | null {
  const key = activity.message_key;
  if (!key || !isActivityMessageKey(key)) return null;

  const params = interpolationParams(activity, key, t, markValue);
  if (!params) return null;

  const contract = activityMessageContract[key] as {
    params: Record<string, ParamType>;
    pluralParam?: string;
  };
  const pluralValue = contract.pluralParam
    ? activity.message_params?.[contract.pluralParam]
    : undefined;
  const count = typeof pluralValue === "number" ? pluralValue : undefined;

  const resolved = t(key, { replace: params, count });
  return typeof resolved === "string" &&
    resolved !== key &&
    !/{{\s*[^}]+}}/.test(resolved)
    ? resolved
    : null;
}

export function resolveActivityMessage(
  activity: Activity,
  t: TFunction,
): string {
  return resolveMessage(activity, t, (_name, value) => value) ?? activity.summary;
}

export interface ActivityMessagePart {
  text: string;
  // The message param this name came from, when the catalog quotes it ('{{card_title}}').
  object?: string;
}

// Private-use marks carry each value's param name through t(), so the sentence can be
// split at the names without guessing at quote characters a title may itself contain.
const VALUE_OPEN = "";
const VALUE_NAME_END = "";
const VALUE_CLOSE = "";
const MARKED_VALUE = /(['‘"“]?)([^]*)([^]*)(['’"”]?)/g;

function splitAtMarkedValues(resolved: string): ActivityMessagePart[] {
  const parts: ActivityMessagePart[] = [];
  const pushText = (text: string) => {
    if (!text) return;
    const last = parts[parts.length - 1];
    if (last && !last.object) last.text += text;
    else parts.push({ text });
  };
  let cursor = 0;
  for (const match of resolved.matchAll(MARKED_VALUE)) {
    const [whole, openQuote, name, value, closeQuote] = match;
    pushText(resolved.slice(cursor, match.index));
    if (openQuote && closeQuote) parts.push({ text: value!, object: name });
    else pushText(`${openQuote}${value}${closeQuote}`);
    cursor = match.index! + whole.length;
  }
  pushText(resolved.slice(cursor));
  return parts;
}

/**
 * The same sentence as resolveActivityMessage, as parts: each name the catalog quotes
 * becomes an object part without its quotes, so rows can set it in weight (comp 01).
 * When the record has no localized form, the backend's own text comes back as is,
 * marked `localized: false`, to be shown apart rather than inside another language.
 */
export function resolveActivityMessageParts(
  activity: Activity,
  t: TFunction,
): { parts: ActivityMessagePart[]; localized: boolean } {
  const resolved = resolveMessage(
    activity,
    t,
    (name, value) => `${VALUE_OPEN}${name}${VALUE_NAME_END}${value}${VALUE_CLOSE}`,
  );
  if (resolved === null) return { parts: [{ text: activity.summary }], localized: false };
  return { parts: splitAtMarkedValues(resolved), localized: true };
}
