// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Link, useLocation, useNavigate, useResolvedPath, type LinkProps } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import { useReturnNavigation } from "@/providers/ReturnNavigationProvider";

function plainClick(event: React.MouseEvent<HTMLAnchorElement>) {
  return !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && event.currentTarget.target !== "_blank";
}

// The link keeps its normal destination for new tabs, unknown origins and
// entries that are no longer adjacent in this person's return registry.
export function useReturnToOrigin(matches: (href: string) => boolean) {
  const navigation = useReturnNavigation();
  const navigate = useNavigate();
  const { state } = useLocation();
  return (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!plainClick(event)) return;
    const origin = navigation?.resolve(state?.bpReturn);
    if (!origin?.canPop || !matches(origin.href)) return;
    event.preventDefault();
    void navigate(-1);
  };
}

// `handoff` is private context for this tab's destination only. It stays in the
// owner's return registry: never in the href, history state or a copied link.
export function ContextLink({ onClick, id, state, handoff, ...props }: LinkProps & { handoff?: unknown }) {
  const navigation = useReturnNavigation();
  const navigate = useNavigate();
  const destination = useResolvedPath(props.to, { relative: props.relative });
  return <Link {...props} id={id} state={state} onClick={(event) => {
    onClick?.(event);
    if (!plainClick(event) || !navigation) return;
    const reference = navigation.capture(event.currentTarget, handoff === undefined ? undefined : { pathname: destination.pathname, value: handoff });
    if (!reference) return;
    event.preventDefault();
    void navigate(props.to, { replace: props.replace, state: { ...state, bpReturn: reference }, preventScrollReset: props.preventScrollReset, relative: props.relative });
  }} />;
}

export function ReturnLink({ to, onClick, returnLabel, children, ...props }: LinkProps & { returnLabel?: ReactNode }) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const navigation = useReturnNavigation();
  const origin = navigation?.resolve(location.state?.bpReturn);
  const canReturn = !!origin?.canPop;
  return <><Link {...props} to={canReturn ? origin.href : to} onClick={(event) => {
    onClick?.(event);
    if (!plainClick(event) || !origin?.canPop) return;
    event.preventDefault();
    void navigate(-1);
  }}>{canReturn && returnLabel ? returnLabel : children}</Link>
    {location.state?.bpReturn && !canReturn ? <p role="status" className="text-xs text-muted-foreground">{t("navigation.previousViewUnavailable")}</p> : null}
  </>;
}
