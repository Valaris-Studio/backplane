// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import { Prose } from "@/components/signal";

// Captured content is untrusted evidence. It may format text, but it never
// fetches, runs or embeds anything: not MarkdownPreview, which renders <img>.
const SAFE_PROTOCOL = /^(https?|mailto):/i;

function safeUrl(url: string): string {
  return SAFE_PROTOCOL.test(url.trim()) ? url : "";
}

interface MarkdownNode {
  type: string;
  value?: string;
  children?: MarkdownNode[];
}

// Raw HTML is shown as the text it is, never parsed into elements.
function htmlAsText() {
  const visit = (node: MarkdownNode) => {
    if (node.type === "html") node.type = "text";
    node.children?.forEach(visit);
  };
  return visit;
}

// Soft breaks belong to captured prose; code nodes retain their exact bytes.
function proseLineBreaks() {
  const visit = (node: MarkdownNode) => {
    node.children = node.children?.flatMap((child) => {
      if (child.type !== "text" || !child.value?.includes("\n")) {
        visit(child);
        return [child];
      }
      return child.value.split("\n").flatMap((value, index) =>
        index ? [{ type: "break" }, { type: "text", value }] : [{ type: "text", value }],
      );
    });
  };
  return visit;
}

function OutboundLink({ href, children }: { href?: string; children: ReactNode }) {
  if (!href) return <span>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow">
      {children}
    </a>
  );
}

const COMPONENTS: Components = {
  a: ({ href, children }) => <OutboundLink href={href}>{children}</OutboundLink>,
  // An image becomes a link to its address, so nothing is fetched on view.
  img: ({ src, alt }) => <OutboundLink href={typeof src === "string" ? src : undefined}>{alt || src}</OutboundLink>,
};

// Captured markdown is prose a person or an agent wrote, so it reads in the prose voice; a wide
// table scrolls inside the measure instead of widening the transcript.
export function ContentMarkdown({ text, className }: { text: string; className?: string }) {
  return (
    <Prose className={cn("min-w-0 [&_table]:block [&_table]:overflow-x-auto", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm, htmlAsText, proseLineBreaks]} urlTransform={safeUrl} components={COMPONENTS}>
        {text}
      </ReactMarkdown>
    </Prose>
  );
}
