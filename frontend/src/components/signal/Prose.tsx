// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import "./prose.css";

export function Prose({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("signal-prose font-prose", className)} {...props} />;
}
