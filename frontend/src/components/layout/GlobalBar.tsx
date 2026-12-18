// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, type ReactNode } from "react";
import { Link, parsePath, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AudioWaveform, BookOpen, Bookmark, Ellipsis } from "lucide-react";
import { ContextLink, useReturnToOrigin } from "@/components/shared/ContextLink";
import { BrandMark } from "@/components/brand/BrandMark";
import { PRODUCT_NAME } from "@/components/brand/product-name";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { DecisionBadge } from "@/features/resolution/DecisionBadge";
import { resolutionCenterLink } from "@/features/resolution/decision-links";
import { useCompanionEnabled } from "@/features/sessions/api/use-sessions";
import { useDocumentTitle } from "@/features/goto/use-document-title";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import { shellTouchTargetClass, shellUtilityClass } from "./shell-utility";
import { SkipToContent } from "./SkipToContent";

const GLOBAL_PAGE_TITLE_KEYS: Record<string, string> = {
  "/": "nav.workspaces",
  "/-/sessions": "shell.sessions",
  "/-/resolution-center": "resolution.title",
};

// The bar of every page that lives outside a workspace. Mount it as the
// page's first child, outside any padded container: it is full bleed. Its
// skip link leads to the page's <main>.
// `publicPage`: a page readable while signed out (the standalone docs). It
// mounts nothing that asks the API for the person, because a 401 there sends
// a signed-out visitor to the sign-in page.
export function GlobalBar({ publicPage = false, panelControls }: { publicPage?: boolean; panelControls?: ReactNode }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const returnHome = useReturnToOrigin(href => parsePath(href).pathname === "/");
  const isMobile = useMediaQuery(panelControls ? "(max-width: 1100px)" : "(max-width: 767px)");
  // Under 420px the name would push a control out of the bar; the mark stays, named.
  const isNarrow = useMediaQuery("(max-width: 419px)");

  const titleKey = GLOBAL_PAGE_TITLE_KEYS[pathname];
  useDocumentTitle([titleKey ? t(titleKey) : undefined]);

  return (
    <>
      <SkipToContent />
      <header
        aria-label={PRODUCT_NAME}
        className="sticky top-0 z-20 flex shrink-0 h-[var(--topbar-height)] items-center gap-[12px] border-b border-border bg-background px-[8px] md:px-[40px]"
      >
        <BrandMark
          compact={isNarrow}
          className={isNarrow ? "w-[44px] shrink-0 justify-center" : "px-[8px] md:px-0"}
          onClick={pathname === resolutionCenterLink() ? returnHome : undefined}
        />
        {!publicPage && panelControls}
        <div className="ml-auto flex min-w-0 items-center gap-[2px]">
          {publicPage ? <PublicControls /> : <SignedInControls isMobile={isMobile} />}
        </div>
      </header>
    </>
  );
}

function DocsLink() {
  const { t } = useTranslation();
  return (
    <Link to="/documentation" className={shellUtilityClass}>
      <BookOpen aria-hidden />
      {t("nav.docs")}
    </Link>
  );
}

// A signed-out reader needs these most, the language above all: inline at
// every width (the three fit at 360px).
function PublicControls() {
  return (
    <>
      <DocsLink />
      <ThemeSwitcher />
      <LanguageSwitcher />
    </>
  );
}

// Under 768px the resolution center, language and account stay in the bar;
// sessions, docs and theme fold behind "More controls" (a deliberate
// exception recorded for the owner: the old headers wrapped them inline).
function SignedInControls({ isMobile }: { isMobile: boolean }) {
  const { t } = useTranslation();
  const CenterLink = useLocation().pathname === "/" ? ContextLink : Link;
  const companionEnabled = useCompanionEnabled() === true;
  const sessionsLink = companionEnabled ? (
    <Link to="/-/sessions" className={shellUtilityClass}>
      <AudioWaveform aria-hidden />
      {t("shell.sessions")}
    </Link>
  ) : null;
  return (
    <>
      <CenterLink
        to={resolutionCenterLink()}
        className={isMobile ? cn(shellTouchTargetClass, "w-auto min-w-[44px] gap-[6px] px-[10px]") : shellUtilityClass}
      >
        <Bookmark aria-hidden />
        <span className={isMobile ? "sr-only" : undefined}>{t("resolution.title")}</span>{" "}
        <DecisionBadge lamp={false} />
      </CenterLink>
      {isMobile ? (
        <>
          <LanguageSwitcher />
          <MoreControls>
            {sessionsLink}
            <DocsLink />
            <ThemeSwitcher />
          </MoreControls>
        </>
      ) : (
        <>
          {sessionsLink}
          <DocsLink />
          <ThemeSwitcher />
          <LanguageSwitcher />
        </>
      )}
      <span className="ml-[6px] inline-flex">
        <AccountMenu />
      </span>
    </>
  );
}

function MoreControls({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const moreRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (moreRef.current) moreRef.current.open = false;
  }, [pathname]);

  return (
    <details
      ref={moreRef}
      className="relative"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }}
    >
      <summary
        aria-label={t("a11y.topbar.moreControls")}
        className={cn(shellTouchTargetClass, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}
      >
        <Ellipsis aria-hidden />
      </summary>
      <div className="absolute right-0 top-full z-30 mt-[4px] flex w-[240px] max-w-[calc(100vw-16px)] flex-col items-stretch gap-[4px] rounded-sm border border-border bg-popover p-[8px] shadow-panel [&>*]:min-h-[44px]">
        {children}
      </div>
    </details>
  );
}
