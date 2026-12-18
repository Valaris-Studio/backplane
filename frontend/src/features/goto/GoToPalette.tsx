// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Kanban, LayoutGrid, Search, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useAuthModes } from "@/features/auth/api/use-auth-modes";
import { useBoards } from "@/features/kanban/api/use-boards";
import { useWorkspaces } from "@/features/workspaces/api/use-workspaces";
import { workspaceHref } from "@/features/workspaces/lib/workspace-directory";
import { cn } from "@/lib/utils";
import { availableDestinations } from "./destinations";
import { foldForSearch, matchesSearch } from "./fold-for-search";
import { isGoToShortcut } from "./use-go-to-hotkey";

// A count spoken on every keystroke talks over the typing; it waits for a pause.
const ANNOUNCE_AFTER_PAUSE_MS = 1400;

interface GoToOption {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  note?: string;
}

interface GoToGroup {
  key: string;
  heading: string;
  options: GoToOption[];
}

interface GoToPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Called when a destination is chosen, just before navigating to it.
  onNavigate?: () => void;
  workspace?: string;
}

export function GoToPalette({ open, onOpenChange, onNavigate, workspace }: GoToPaletteProps) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[560px] gap-0 self-start overflow-hidden p-0 sm:mt-[12vh] sm:p-0">
        <DialogTitle className="sr-only">{t("shell.goto.title")}</DialogTitle>
        {open ? (
          <GoToSearch
            workspace={workspace}
            onClose={() => onOpenChange(false)}
            onChoose={() => {
              onNavigate?.();
              onOpenChange(false);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

// Mounted only while the palette is open, so its reads happen on open and
// never on page load.
function GoToSearch({
  workspace,
  onClose,
  onChoose,
}: {
  workspace?: string;
  onClose: () => void;
  onChoose: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const listboxId = useId();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [announcement, setAnnouncement] = useState("");

  const companionEnabled = useAuthModes().data?.companion_enabled === true;
  const boards = useBoards(workspace ?? "", { enabled: Boolean(workspace) });
  const workspaces = useWorkspaces();

  const foldedQuery = foldForSearch(query);
  const groups = useMemo<GoToGroup[]>(() => {
    const destinationOptions: GoToOption[] = workspace
      ? availableDestinations(companionEnabled).map((destination) => ({
          id: `destination-${destination.key}`,
          label: t(destination.labelKey),
          href: destination.href(workspace),
          icon: destination.icon,
        }))
      : [];
    const boardOptions: GoToOption[] = workspace
      ? (boards.data ?? []).map((board) => ({
          id: `board-${board.id}`,
          label: board.name,
          href: `/${workspace}/boards/${board.slug ?? board.id}`,
          icon: Kanban,
          note: board.is_frozen ? t("shell.goto.frozen") : undefined,
        }))
      : [];
    const workspaceOptions: GoToOption[] = (workspaces.data ?? [])
      .filter((candidate) => candidate.slug !== workspace)
      .map((candidate) => ({
        id: `workspace-${candidate.id}`,
        label: candidate.name,
        href: workspaceHref(candidate.slug),
        icon: LayoutGrid,
      }));
    return [
      { key: "destinations", heading: t("shell.goto.groups.destinations"), options: destinationOptions },
      { key: "boards", heading: t("shell.goto.groups.boards"), options: boardOptions },
      { key: "workspaces", heading: t("shell.goto.groups.workspaces"), options: workspaceOptions },
    ]
      .map((group) => ({ ...group, options: group.options.filter((option) => matchesSearch(option.label, foldedQuery)) }))
      .filter((group) => group.options.length > 0);
  }, [boards.data, companionEnabled, foldedQuery, t, workspace, workspaces.data]);

  const flatOptions = useMemo(() => groups.flatMap((group) => group.options), [groups]);
  const active = flatOptions[Math.min(activeIndex, flatOptions.length - 1)];
  const optionDomId = (option: GoToOption) => `${listboxId}-${option.id}`;
  const resultCount = flatOptions.length;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!active) return;
    document.getElementById(optionDomId(active))?.scrollIntoView?.({ block: "nearest" });
    // optionDomId is derived from listboxId, which never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Cleared first, so the same count said twice is still announced twice.
  useEffect(() => {
    setAnnouncement("");
    if (!foldedQuery) return;
    const timer = window.setTimeout(
      () => setAnnouncement(t("shell.goto.results", { count: resultCount })),
      ANNOUNCE_AFTER_PAUSE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [foldedQuery, resultCount, t]);

  function choose(option: GoToOption) {
    onChoose();
    navigate(option.href);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (isGoToShortcut(event.nativeEvent)) {
      event.preventDefault();
      onClose();
      return;
    }
    // The first Escape empties the field; the dialog closes on the next one.
    if (event.key === "Escape" && query) {
      event.preventDefault();
      setQuery("");
      setActiveIndex(0);
      return;
    }
    if (resultCount === 0) return;
    const current = Math.min(activeIndex, resultCount - 1);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current + 1) % resultCount);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current - 1 + resultCount) % resultCount);
    } else if (event.key === "Enter" && active) {
      event.preventDefault();
      choose(active);
    }
  }

  const loadingMessages = [
    workspace && boards.isPending ? t("shell.goto.loadingBoards") : null,
    workspaces.isPending ? t("shell.goto.loadingWorkspaces") : null,
  ].filter(Boolean);
  const errorMessages = [
    workspace && boards.isError ? t("shell.goto.boardsError") : null,
    workspaces.isError ? t("shell.goto.workspacesError") : null,
  ].filter(Boolean);

  return (
    <div className="flex max-h-[min(560px,calc(100dvh-24px))] flex-col">
      <div className="flex h-[48px] shrink-0 items-center gap-[10px] border-b border-border px-[16px]">
        <Search className="size-[16px] shrink-0 text-muted-foreground" aria-hidden />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label={t("shell.goto.input")}
          aria-autocomplete="list"
          aria-expanded={resultCount > 0}
          aria-controls={listboxId}
          aria-activedescendant={active ? optionDomId(active) : undefined}
          aria-describedby={hintId}
          autoComplete="off"
          spellCheck={false}
          placeholder={t("shell.goto.placeholder")}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-lead text-foreground outline-none placeholder:text-muted-foreground"
        />
      </div>

      <div id={listboxId} role="listbox" aria-label={t("shell.goto.title")} className="min-h-0 flex-1 overflow-y-auto p-[6px]">
        {groups.map((group) => (
          <OptionGroup key={group.key} heading={group.heading}>
            {group.options.map((option) => {
              const isActive = option === active;
              const Icon = option.icon;
              return (
                <div
                  key={option.id}
                  id={optionDomId(option)}
                  role="option"
                  aria-selected={isActive}
                  aria-label={option.note ? `${option.label}, ${option.note}` : undefined}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => setActiveIndex(flatOptions.indexOf(option))}
                  onClick={() => choose(option)}
                  className={cn(
                    "flex min-h-[40px] cursor-pointer items-center gap-[10px] rounded-sm px-[10px] text-body text-ink-2 max-md:min-h-[44px]",
                    // The active option: weight plus a 3:1 boundary, never hue alone.
                    isActive && "bg-surface-2 font-semibold text-foreground shadow-[inset_0_0_0_1px_var(--color-control)]",
                  )}
                >
                  <Icon className="size-[16px] shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 truncate">{option.label}</span>
                  {option.note ? <span className="ml-auto shrink-0 text-fine font-normal text-muted-foreground">{option.note}</span> : null}
                </div>
              );
            })}
          </OptionGroup>
        ))}
      </div>

      <div className="shrink-0 px-[16px] empty:hidden">
        {resultCount === 0 && loadingMessages.length === 0 ? (
          <p className="py-[12px] text-body text-ink-2">{t("shell.goto.empty", { query: query.trim() })}</p>
        ) : null}
        {loadingMessages.map((message) => (
          <p key={message} className="py-[4px] text-fine text-muted-foreground">{message}</p>
        ))}
        {errorMessages.map((message) => (
          <p key={message} className="py-[4px] text-fine text-failure">{message}</p>
        ))}
      </div>

      <div className="flex shrink-0 items-center justify-between gap-[12px] border-t border-border px-[16px] py-[8px] text-fine text-muted-foreground">
        <p id={hintId}>{t("shell.goto.hint")}</p>
        <p aria-hidden="true">{t("shell.goto.results", { count: resultCount })}</p>
        <p role="status" className="sr-only">{announcement}</p>
      </div>
    </div>
  );
}

function OptionGroup({ heading, children }: { heading: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <div role="group" aria-labelledby={headingId} className="pb-[6px]">
      <div id={headingId} role="presentation" className="px-[10px] pb-[4px] pt-[8px] text-fine font-semibold text-muted-foreground">
        {heading}
      </div>
      {children}
    </div>
  );
}
