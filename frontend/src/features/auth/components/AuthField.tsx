// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { InputHTMLAttributes } from "react";
import { Input } from "@/components/ui/input";
import { Notice } from "./Notice";

type AuthFieldProps = {
  id: string;
  label: string;
  hint?: string;
  error?: string | null;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "aria-invalid" | "aria-describedby">;

// Label above the field; the field's error takes the hint's place and is
// what the field describes itself with, so it is read with the field.
export function AuthField({ id, label, hint, error, ...inputProps }: AuthFieldProps) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = error ? errorId : hint ? hintId : undefined;

  return (
    <div>
      <label htmlFor={id} className="mb-[6px] block text-small font-semibold text-foreground">
        {label}
      </label>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="h-[44px] text-body sm:h-[40px] md:text-body aria-invalid:border-failure"
        {...inputProps}
      />
      {error ? (
        <Notice id={errorId} className="mt-[6px] text-small">
          {error}
        </Notice>
      ) : hint ? (
        <p id={hintId} className="mt-[6px] text-fine text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
