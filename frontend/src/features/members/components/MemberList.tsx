// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { KeyRound, Plus, Trash2 } from "lucide-react";
import { AddMemberDialog } from "./AddMemberDialog";
import { TemporaryPasswordDialog } from "./TemporaryPasswordDialog";
import {
  useMembers,
  useRemoveMember,
  useUpdateMemberRole,
} from "../api/use-members";
import { useAuthModes } from "@/features/auth/api/use-auth-modes";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/layout/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { formatExactDateTime, formatShortDate } from "@/lib/format";
import { getInitials } from "@/lib/initials";
import { useWorkspaceAdmin } from "@/hooks/useWorkspaceAdmin";
import { resolveApiErrorMessage } from "@/lib/localized-errors";
import type { WorkspaceMember, WorkspaceRole } from "@/types/member";

// Rank backs the self-demotion check: any move DOWN this ladder on your own
// row can strip your ability to undo it, so it asks for confirmation first.
const roleRank: Record<WorkspaceRole, number> = {
  owner: 3,
  admin: 2,
  member: 1,
  viewer: 0,
};
const allRoles: WorkspaceRole[] = ["owner", "admin", "member", "viewer"];


interface MemberListProps {
  slug: string;
}

export function MemberList({ slug }: MemberListProps) {
  const { t, i18n } = useTranslation();
  const { data: members, isLoading, isError: membersFailed, isFetching: membersFetching, refetch: refetchMembers } = useMembers(slug);
  const { data: modes } = useAuthModes();
  const {
    role: viewerRole,
    membership: viewerMembership,
    isLoading: viewerRoleLoading,
  } = useWorkspaceAdmin(slug);
  const removeMember = useRemoveMember(slug);
  const updateMemberRole = useUpdateMemberRole(slug);
  const [createOpen, setCreateOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<WorkspaceMember | null>(null);
  const [confirmSelfDemotion, setConfirmSelfDemotion] = useState<{
    userId: string;
    role: WorkspaceRole;
  } | null>(null);
  const [tempPasswordFor, setTempPasswordFor] = useState<WorkspaceMember | null>(null);

  // The server allows role management only for admins/owners, and any change
  // touching the owner role only for owners — mirror those gates so the UI
  // never offers a control that can only end in a 403.
  const canManageRoles =
    !viewerRoleLoading && (viewerRole === "admin" || viewerRole === "owner");
  const assignableRoles =
    viewerRole === "owner" ? allRoles : allRoles.filter((role) => role !== "owner");

  const canChangeRoleOf = (member: WorkspaceMember) =>
    canManageRoles && (member.role !== "owner" || viewerRole === "owner");

  const submitRoleChange = (userId: string, role: WorkspaceRole) => {
    updateMemberRole.mutate(
      { userId, role },
      {
        onSuccess: () => {
          setConfirmSelfDemotion(null);
          toast.success(t("members.roleChanged"));
        },
        onError: (error) => {
          setConfirmSelfDemotion(null);
          toast.error(
            resolveApiErrorMessage(error, t, i18n, {
              fallbackKey: "members.roleChangeFailed",
            }),
          );
        },
      },
    );
  };

  const handleRoleSelect = (member: WorkspaceMember, nextRole: WorkspaceRole) => {
    if (nextRole === member.role) return;
    // Identity comes from the same membership the role gate resolves (by
    // email), not from /me's raw id — two keys for one decision can diverge
    // and silently skip this confirmation.
    const isSelfDemotion =
      viewerMembership?.user_id === member.user_id &&
      roleRank[nextRole] < roleRank[member.role];
    if (isSelfDemotion) {
      setConfirmSelfDemotion({ userId: member.user_id, role: nextRole });
      return;
    }
    submitRoleChange(member.user_id, nextRole);
  };

  if (isLoading) {
    return (
      <SkeletonRegion label={t("members.loadingList")} className="space-y-[var(--page-section-gap)]">
        <Skeleton className="h-[44px]" />
        <div className="border-y border-border">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="flex min-h-[44px] items-center gap-3 border-b border-border px-2 last:border-b-0">
              <Skeleton className="size-[28px] rounded-full" />
              <Skeleton className="h-4 w-[min(16rem,50%)]" />
              <Skeleton className="ml-auto h-3.5 w-20" />
            </div>
          ))}
        </div>
      </SkeletonRegion>
    );
  }

  return (
    <div className="space-y-[var(--page-section-gap)]">
      <PageHeader
        title={t("members.title")}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            {t("members.addMember")}
          </Button>
        }
      />

      {membersFailed && !members ? (
        <EmptyState
          variant="error"
          title={t("members.listLoadFailedTitle")}
          description={t("members.listLoadFailed")}
          onRetry={() => void refetchMembers()}
          retrying={membersFetching}
        />
      ) : !members?.length ? (
        <EmptyState
          title={t("members.empty")}
          description={t("members.emptyDescription")}
          // The header's Add member is the page's one primary; this is the same action, quieter.
          action={
            <Button variant="outline" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              {t("members.addMember")}
            </Button>
          }
        />
      ) : (
        <ul role="list" aria-label={t("members.title")} className="border-y border-border">
          {members.map((member) => {
            const displayName = member.name || member.email;
            return (
              <li
                key={member.user_id}
                data-member-row
                className="group flex min-h-[44px] flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-2 py-2 transition-colors duration-150 ease-out last:border-b-0 hover:bg-surface-1 has-[:focus-visible]:bg-surface-1"
              >
                <Avatar className="size-[28px]">
                  <AvatarFallback className="text-xs">
                    {getInitials(member.name, member.email)}
                  </AvatarFallback>
                </Avatar>

                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate text-row font-semibold text-foreground">
                    {displayName}
                  </p>
                  <p className="truncate text-[13px] leading-5 text-ink-2">
                    {member.name ? member.email : formatShortDate(member.joined_at)}
                  </p>
                </div>

                <div data-slot="member-role" className="flex w-[152px] items-center justify-end">
                  {canChangeRoleOf(member) ? (
                    <Select
                      className="w-full"
                      value={member.role}
                      onValueChange={(next) => handleRoleSelect(member, next as WorkspaceRole)}
                    >
                      <SelectTrigger
                        // Quiet in the row: the role reads as text until hover, focus or open.
                        className="h-[36px] border-transparent bg-transparent hover:border-control aria-expanded:border-control focus-visible:border-control max-sm:h-[44px]"
                        // The select appends the role it shows to these words (ruling 29.3).
                        aria-label={t("a11y.members.changeRoleNamed", { name: displayName })}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {assignableRoles.map((role) => (
                          <SelectItem key={role} value={role}>
                            {t(`members.roles.${role}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <RichTooltip i18nKey="workspace.members.roles" side="left">
                      <span className="text-[13px] font-semibold text-ink-2">
                        {t(`members.roles.${member.role}`)}
                      </span>
                    </RichTooltip>
                  )}
                </div>

                <time
                  dateTime={member.joined_at}
                  title={formatExactDateTime(member.joined_at)}
                  className="hidden w-28 text-right text-small text-ink-2 tabular-nums lg:inline-block"
                >
                  {formatShortDate(member.joined_at)}
                </time>

                <div data-slot="member-actions" className="flex w-20 items-center justify-end gap-1">
                  {modes?.password_enabled ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="shrink-0 max-sm:size-[44px] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                      onClick={() => setTempPasswordFor(member)}
                      aria-label={t("a11y.members.setTempPasswordNamed", { name: displayName })}
                    >
                      <KeyRound aria-hidden="true" className="h-4 w-4" />
                    </Button>
                  ) : null}

                  {member.role !== "owner" ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="shrink-0 text-failure max-sm:size-[44px] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                      onClick={() => setConfirmRemove(member)}
                      aria-label={t("a11y.members.removeMemberNamed", { name: displayName })}
                    >
                      <Trash2 aria-hidden="true" className="h-4 w-4" />
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <AddMemberDialog
        slug={slug}
        open={createOpen}
        onOpenChange={setCreateOpen}
      />

      {confirmSelfDemotion ? (
        // Mounted only while pending: the Dialog exit animation would keep a
        // cancelled confirmation in the accessibility tree for another ~300ms;
        // unmounting removes it the moment the operator backs out.
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setConfirmSelfDemotion(null)}
          title={t("members.selfDemoteTitle")}
          description={t("members.selfDemoteConfirm")}
          confirmLabel={t("members.selfDemoteAction")}
          pending={updateMemberRole.isPending}
          onConfirm={() =>
            submitRoleChange(confirmSelfDemotion.userId, confirmSelfDemotion.role)
          }
        />
      ) : null}

      <TemporaryPasswordDialog
        slug={slug}
        member={tempPasswordFor}
        onOpenChange={(open) => !open && setTempPasswordFor(null)}
      />

      <Dialog
        open={!!confirmRemove}
        onOpenChange={(open) => !open && setConfirmRemove(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("members.removeTitle")}</DialogTitle>
            <DialogDescription>
              {t("members.removeConfirm", {
                name: confirmRemove?.name || confirmRemove?.email,
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmRemove(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={removeMember.isPending}
              onClick={() => {
                if (!confirmRemove) return;
                removeMember.mutate(confirmRemove.user_id, {
                  onSuccess: () => setConfirmRemove(null),
                });
              }}
            >
              {t("members.remove")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
