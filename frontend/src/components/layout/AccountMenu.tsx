// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { Bookmark, Key, KeyRound, LogOut, Plug, Plus } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuthModes } from "@/features/auth/api/use-auth-modes";
import { ChangePasswordDialog } from "@/features/auth/components/ChangePasswordDialog";
import { performLocalLogout } from "@/features/auth/local-logout";
import { useCurrentUser } from "@/features/notifications/api/use-current-user";
import { useMcpConnections } from "@/features/settings/api/use-mcp-connections";
import { ApiKeyList } from "@/features/settings/components/ApiKeyList";
import { CreateApiKeyDialog } from "@/features/settings/components/CreateApiKeyDialog";
import { McpConnectionList } from "@/features/settings/components/McpConnectionList";
import {
  ACCOUNT_DIALOG_PARAM,
  API_KEYS_DIALOG,
} from "@/features/settings/utils/api-keys-dialog-link";
import { DecisionBadge } from "@/features/resolution/DecisionBadge";
import { resolutionCenterLink } from "@/features/resolution/decision-links";
import { useLiveWorkspaceSlug } from "@/features/goto/use-live-workspace-slug";
import { getInitials } from "@/lib/initials";

// The links in this menu look and size exactly like its DropdownMenuItems.
const menuLinkClass =
  "relative flex min-h-[34px] cursor-pointer select-none items-center gap-[8px] rounded-[var(--radius-sm)] px-[10px] py-[6px] text-body outline-none transition-colors duration-150 hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-control pointer-coarse:min-h-[44px]";

// Mounted only while the menu is open, so an install with the remote MCP off
// pays no request per page. While off, the entry stays for as long as the
// person still has a connection: ending access must always remain possible.
function ConnectedAgentsItem({
  remoteMcpOn,
  onSelect,
}: {
  remoteMcpOn: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const { data: connections } = useMcpConnections({ enabled: !remoteMcpOn });
  if (!remoteMcpOn && !connections?.length) return null;
  return (
    <DropdownMenuItem onClick={onSelect}>
      <Plug className="size-[16px] text-muted-foreground" />
      {t("settings.mcpConnections.title")}
    </DropdownMenuItem>
  );
}

// Global account entry point: avatar trigger + menu with account actions.
// Both dialogs are hoisted OUTSIDE the DropdownMenu — DropdownMenuItem
// force-closes the menu on click, so anything mounted inside the menu content
// would unmount before it could open.
export function AccountMenu() {
  const { t } = useTranslation();
  const { slug } = useParams();
  const resolvedSlug = useLiveWorkspaceSlug(slug);
  const location = useLocation();
  const { data: user } = useCurrentUser();
  const { data: modes } = useAuthModes();
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [apiKeysOpen, setApiKeysOpen] = useState(false);
  const [createKeyOpen, setCreateKeyOpen] = useState(false);
  const [connectionsOpen, setConnectionsOpen] = useState(false);
  const identityId = useId();
  const [searchParams, setSearchParams] = useSearchParams();
  const apiKeysRequested = searchParams.get(ACCOUNT_DIALOG_PARAM) === API_KEYS_DIALOG;

  // A link (an MCP update notification) asked for the API keys. The parameter
  // is dropped once honoured so a reload or Back does not reopen the dialog.
  useEffect(() => {
    if (!apiKeysRequested) return;
    setApiKeysOpen(true);
    setSearchParams(
      (params) => {
        params.delete(ACCOUNT_DIALOG_PARAM);
        return params;
      },
      { replace: true },
    );
  }, [apiKeysRequested, setSearchParams]);

  const canChangePassword = Boolean(modes?.password_enabled);
  // Behind IAP or an authenticating proxy (both tiers off) there is nothing
  // app-level to sign out of — same rule as SignOutLink.
  const canSignOut = Boolean(
    modes && (modes.oidc_enabled || modes.password_enabled),
  );

  return (
    <>
      <DropdownMenu key={location.key}>
        <DropdownMenuTrigger
          aria-label={t("a11y.account.menu")}
          className="group inline-flex shrink-0 items-center justify-center rounded-full max-md:size-[44px]"
        >
          <Avatar className="size-[28px] text-fine transition-shadow duration-150 group-hover:ring-2 group-hover:ring-ring/40">
            {user?.avatar_url ? (
              <AvatarImage src={user.avatar_url} alt="" />
            ) : (
              <AvatarFallback>
                {getInitials(user?.name, user?.email)}
              </AvatarFallback>
            )}
          </Avatar>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-[240px]">
          <DropdownMenuLabel id={identityId} className="normal-case tracking-normal">
            <p className="truncate text-body font-semibold text-foreground">
              {user?.name || user?.email}
            </p>
            <p className="truncate text-small font-normal text-muted-foreground">
              {user?.email}
            </p>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {/* The identity is no item, so the actions carry it as their group's name. */}
          <div role="group" aria-labelledby={identityId}>
            <Link
              to={resolutionCenterLink(slug)}
              role="menuitem"
              tabIndex={-1}
              className={menuLinkClass}
            >
              <Bookmark className="size-[16px] text-muted-foreground" aria-hidden />
              {t("resolution.title")}{" "}
              {(!slug || resolvedSlug) && <DecisionBadge workspace={resolvedSlug} />}
            </Link>
            {canChangePassword && (
              <DropdownMenuItem onClick={() => setChangePasswordOpen(true)}>
                <KeyRound className="size-[16px] text-muted-foreground" />
                {t("auth.changePassword")}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => setApiKeysOpen(true)}>
              <Key className="size-[16px] text-muted-foreground" />
              {t("settings.apiKeysTitle")}
            </DropdownMenuItem>
            {modes && (
              <ConnectedAgentsItem
                remoteMcpOn={Boolean(modes.remote_mcp_enabled)}
                onSelect={() => setConnectionsOpen(true)}
              />
            )}
            {canSignOut && (
              <>
                <DropdownMenuSeparator />
                {modes?.oidc_enabled ? (
                  // When both tiers are on, the OIDC leg wins: it clears the
                  // same session cookie AND ends the IdP session. A full-page
                  // navigation, so it stays a real link, reached as a menu item.
                  <a
                    href={modes.logout_path}
                    role="menuitem"
                    tabIndex={-1}
                    className={menuLinkClass}
                  >
                    <LogOut className="size-[16px] text-muted-foreground" />
                    {t("auth.signOut")}
                  </a>
                ) : (
                  <DropdownMenuItem onClick={performLocalLogout}>
                    <LogOut className="size-[16px] text-muted-foreground" />
                    {t("auth.signOut")}
                  </DropdownMenuItem>
                )}
              </>
            )}
          </div>
        </DropdownMenuContent>
      </DropdownMenu>

      <ChangePasswordDialog
        open={changePasswordOpen}
        onOpenChange={setChangePasswordOpen}
      />

      <Dialog open={apiKeysOpen} onOpenChange={setApiKeysOpen}>
        {/* Three-part contract (see BoardLoopDialog): the panel is a capped
            flex column, the KEY LIST owns the scroll, and header/footer stay
            pinned however many keys accumulate. */}
        <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>{t("settings.apiKeysTitle")}</DialogTitle>
            <DialogDescription>
              {t("settings.apiKeysDescription")}
            </DialogDescription>
          </DialogHeader>
          <div
            className="min-h-0 flex-1 overflow-y-auto pr-1"
            data-testid="api-keys-scroll-region"
          >
            <ApiKeyList />
          </div>
          <DialogFooter>
            <Button onClick={() => setCreateKeyOpen(true)}>
              <Plus className="size-[16px]" />
              {t("settings.generateKey")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CreateApiKeyDialog open={createKeyOpen} onOpenChange={setCreateKeyOpen} />

      <Dialog open={connectionsOpen} onOpenChange={setConnectionsOpen}>
        <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>{t("settings.mcpConnections.title")}</DialogTitle>
            <DialogDescription>{t("settings.mcpConnections.description")}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <McpConnectionList />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
