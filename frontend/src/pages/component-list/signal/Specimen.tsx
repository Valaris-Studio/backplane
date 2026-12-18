// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { SectionHeading } from "@/components/signal";

interface SpecimenProps {
  id: string;
  title: string;
  children: ReactNode;
}

export function Specimen({ id, title, children }: SpecimenProps) {
  const headingId = `${id}-heading`;

  return (
    <section id={id} aria-labelledby={headingId} className="scroll-mt-[72px] space-y-[14px]">
      <SectionHeading as="h3" id={headingId} title={title} />
      {children}
    </section>
  );
}
