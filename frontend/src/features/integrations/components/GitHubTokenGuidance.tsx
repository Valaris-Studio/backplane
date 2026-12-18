// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";

export function GitHubTokenGuidance({ id, headingLevel: Heading = "h3" }: { id?: string; headingLevel?: "h3" | "h4" }) {
  const { t } = useTranslation();
  const titleId = useId();

  return (
    <section
      id={id}
      aria-labelledby={titleId}
      data-testid="pat-scope-guidance"
      className="max-w-[68ch] space-y-2 border-l border-control pl-4 text-body"
    >
      <Heading id={titleId} className="font-semibold text-foreground">
        {t("integrations.pat.githubPermissions.title")}
      </Heading>
      <p className="text-ink-2">
        {t("integrations.pat.githubPermissions.repositorySelection")}
      </p>
      <ul className="list-disc space-y-1 pl-5">
        {(["contents", "pullRequests", "actions", "commitStatuses"] as const).map(
          (permission) => (
            <li key={permission}>
              {t(`integrations.pat.githubPermissions.${permission}`)}
            </li>
          ),
        )}
      </ul>
      <p className="text-ink-2">
        {t("integrations.pat.githubPermissions.verificationLimit")}
      </p>
      <p className="text-small text-ink-2">
        {t("integrations.pat.scopeGuidance.githubClassic")}
      </p>
      <a
        href="https://github.com/settings/personal-access-tokens"
        target="_blank"
        rel="noreferrer"
        className="inline-flex min-h-[44px] items-center rounded-sm font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {t("integrations.pat.githubPermissions.settingsLink")}
      </a>
    </section>
  );
}
