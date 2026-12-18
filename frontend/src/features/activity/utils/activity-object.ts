// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Activity } from "@/types/activity";

// The message param that names the row's own object, for the types a row can link to.
const OBJECT_TITLE_PARAM: Partial<Record<Activity["entity_type"], string>> = {
  card: "card_title",
  note: "note_title",
  resource: "resource_name",
};

export function activityObjectParam(activity: Activity): string | null {
  return OBJECT_TITLE_PARAM[activity.entity_type] ?? null;
}
