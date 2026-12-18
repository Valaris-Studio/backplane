// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { EmptyState } from "@/components/layout/EmptyState";
import { RowList } from "@/components/signal";
import { ConnectionRow } from "./ConnectionRow";
import { ConnectGitHubButton } from "./ConnectGitHubButton";
import { AddTokenButton } from "./AddTokenButton";
import { useMembers } from "@/features/members/api/use-members";
import type { GitConnection } from "@/types/git";

interface ConnectionListProps {
  slug: string;
  connections: GitConnection[];
  isAdmin: boolean;
  onAddToken: () => void;
}

export function ConnectionList({
  slug,
  connections,
  isAdmin,
  onAddToken,
}: ConnectionListProps) {
  const { t } = useTranslation();
  const membersQuery = useMembers(slug);

  function resolveUserName(userId: string): string | null {
    const match = membersQuery.data?.find((m) => m.user_id === userId);
    return match?.name ?? match?.email ?? null;
  }

  // The empty state has to teach, not just report emptiness: an owner who has
  // never issued a PAT needs to know WHY Backplane wants a credential before
  // being asked for one.
  if (connections.length === 0) {
    return (
      <EmptyState
        headingLevel={3}
        title={t("integrations.connectionsEmptyTitle")}
        description={
          <>
            {t("integrations.connectionsEmptyBody")} {t("integrations.connectionsEmptyHint")}
          </>
        }
        action={<ConnectGitHubButton slug={slug} disabled={!isAdmin} />}
        secondaryAction={<AddTokenButton onClick={onAddToken} disabled={!isAdmin} />}
        className="py-4"
      />
    );
  }

  return (
    <RowList role="list" className="border-t border-border">
      {connections.map((connection) => (
        <ConnectionRow
          key={connection.id}
          slug={slug}
          connection={connection}
          resolveUserName={resolveUserName}
          isAdmin={isAdmin}
        />
      ))}
    </RowList>
  );
}
