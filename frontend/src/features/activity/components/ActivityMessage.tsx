// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Activity } from "@/types/activity";
import { activityObjectParam } from "../utils/activity-object";
import { resolveActivityMessageParts } from "../utils/resolve-activity-message";

interface ActivityMessageProps {
  activity: Activity;
  // Renders the row's own object as a link; absent when the row has no destination.
  linkObject?: (text: string) => ReactNode;
}

/**
 * An activity sentence as comp 01 sets it: every name in weight and without quotes,
 * the row's own object as its link. A record with no localized form shows the
 * backend's text as is, marked as English, so it is never read as part of a
 * sentence in another language.
 */
export function ActivityMessage({ activity, linkObject }: ActivityMessageProps) {
  const { t } = useTranslation();
  const { parts, localized } = resolveActivityMessageParts(activity, t);

  if (!localized) {
    const summary = parts[0]?.text ?? "";
    return <span lang="en">{linkObject ? linkObject(summary) : summary}</span>;
  }

  const objectParam = activityObjectParam(activity);
  const objectIndex = parts.findIndex((part) => part.object && part.object === objectParam);
  // A sentence that does not name its object (a bulk create) links as a whole.
  if (linkObject && objectIndex < 0) return <>{linkObject(parts.map((part) => part.text).join(""))}</>;

  // Text parts stay bare text and the link sits straight in the sentence, so it reads
  // (and is measured) as a link inside running text.
  return (
    <>
      {parts.map((part, index) => {
        if (!part.object) return <Fragment key={index}>{part.text}</Fragment>;
        if (index === objectIndex) {
          return linkObject ? (
            <Fragment key={index}>{linkObject(part.text)}</Fragment>
          ) : (
            <strong key={index} className="font-semibold text-foreground">
              {part.text}
            </strong>
          );
        }
        return (
          <span key={index} className="font-medium text-foreground">
            {part.text}
          </span>
        );
      })}
    </>
  );
}
