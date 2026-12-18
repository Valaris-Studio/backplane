// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment } from "react";
import { useDocumentationSectionTranslator } from "../section-localization";
import { useDocumentationCopy } from "../use-documentation-copy";
import type { ToolParamDoc } from "./data";

const HEADER_CELL = "border-b border-control pb-1.5 text-fine font-semibold text-ink-2";
const CELL = "border-b border-border py-2";

// A table drawn on rules: the control boundary under the header row, fine
// rules between parameters, no cell boxes.
export function ParamsGrid({ params }: { params: ToolParamDoc[] }) {
  const { copy } = useDocumentationCopy();
  const translate = useDocumentationSectionTranslator();
  if (params.length === 0) {
    return (
      <p className="text-body text-muted-foreground">
        {copy.mcpReference.noParameters}
      </p>
    );
  }
  return (
    <div data-doc-table-columns="3" className="grid grid-cols-[minmax(0,auto)_auto_minmax(0,1fr)] gap-x-5 text-body">
      <span className={HEADER_CELL}>{copy.mcpReference.parameterName}</span>
      <span className={HEADER_CELL}>{copy.mcpReference.parameterRequired}</span>
      <span className={HEADER_CELL}>{copy.mcpReference.parameterDescription}</span>
      {params.map((param) => (
        <Fragment key={param.name}>
          <code className={`${CELL} font-mono text-figure text-foreground`}>
            {param.name}
          </code>
          <span className={`${CELL} text-small text-muted-foreground`}>
            {param.required
              ? copy.mcpReference.requiredValue
              : copy.mcpReference.optionalValue}
          </span>
          <span className={`${CELL} text-foreground`}>
            {translate(param.description)}
          </span>
        </Fragment>
      ))}
    </div>
  );
}
