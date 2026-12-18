// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";

// Roles are configuration: a built-in role has a display name in the catalog,
// a custom one has only the identifier someone typed. Show the display name
// when there is one, otherwise the identifier set as data, so a list never
// mixes translated names with raw keys that look like missing translations.
export function RoleName({ role }: { role: string }) {
  const { t, i18n } = useTranslation();
  const key = `teams.roles.${role}`;
  if (i18n.exists(key)) return <>{t(key)}</>;
  return <span className="font-data">{role}</span>;
}
