// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { StatusSentence, type StatusClause } from "@/components/signal";
import { useGitConnections } from "@/features/integrations/api/use-git-connections";
import { isConnectionFailing } from "@/features/integrations/utils/connection-health";
import { useWebhooks } from "@/features/settings/api/use-webhooks";

interface SettingsStatusSentenceProps {
  slug: string;
  /** Webhooks are fetched only for the people allowed to see them. */
  includeWebhooks: boolean;
  className?: string;
}

export function SettingsStatusSentence({ slug, includeWebhooks, className }: SettingsStatusSentenceProps) {
  const connections = useGitConnections(slug);
  const failingConnections = connections.data?.filter(isConnectionFailing).length ?? 0;

  if (includeWebhooks) {
    return <WithWebhookFailures slug={slug} failingConnections={failingConnections} className={className} />;
  }
  return <SettingsSentence failingConnections={failingConnections} failingWebhooks={0} className={className} />;
}

function WithWebhookFailures({
  slug,
  failingConnections,
  className,
}: {
  slug: string;
  failingConnections: number;
  className?: string;
}) {
  const webhooks = useWebhooks(slug);
  // failure_count is consecutive: the backend resets it on the next accepted delivery.
  const failingWebhooks = webhooks.data?.filter((webhook) => webhook.failure_count > 0).length ?? 0;
  return (
    <SettingsSentence failingConnections={failingConnections} failingWebhooks={failingWebhooks} className={className} />
  );
}

function SettingsSentence({
  failingConnections,
  failingWebhooks,
  className,
}: {
  failingConnections: number;
  failingWebhooks: number;
  className?: string;
}) {
  const { t } = useTranslation();
  // Normal state is unlit: with nothing failing the page says nothing.
  if (failingConnections === 0 && failingWebhooks === 0) return null;

  const clauses: StatusClause[] = [
    {
      key: "connections-failing",
      count: failingConnections,
      kind: "failure",
      label: t("settings.status.connectionsFailing", { count: failingConnections }),
      to: { hash: "#integrations" },
    },
    {
      key: "webhooks-failing",
      count: failingWebhooks,
      kind: "failure",
      label: t("settings.status.webhooksFailing", { count: failingWebhooks }),
      to: { hash: "#webhooks" },
    },
  ];

  return <StatusSentence clauses={clauses} quiet={null} label={t("settings.status.label")} className={className} />;
}
