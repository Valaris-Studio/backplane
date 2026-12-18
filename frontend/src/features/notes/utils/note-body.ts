// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

interface DocNode {
  type?: string;
  text?: string;
  content?: DocNode[];
}

// Containers that hold nothing a reader can see once their text is gone. Any other
// node (an image, a rule, a table, a mention, an attachment) is content in itself.
const TEXT_CONTAINERS = new Set(["doc", "paragraph", "heading", "hardBreak"]);

function isBlankNode(node: DocNode): boolean {
  if (node.type === "text") return !node.text?.trim();
  if (!node.type || !TEXT_CONTAINERS.has(node.type)) return false;
  return (node.content ?? []).every(isBlankNode);
}

const VISIBLE_HTML_ELEMENT = /<(img|hr|table|video|audio|iframe|svg)\b/i;

// Bodies arrive as ProseMirror JSON, HTML or markdown; an editor that was opened
// and left empty stores an empty paragraph rather than an empty string.
export function isBlankNoteBody(content: string): boolean {
  const trimmed = content.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("{")) {
    try {
      return isBlankNode(JSON.parse(trimmed) as DocNode);
    } catch {
      return false;
    }
  }
  if (trimmed.startsWith("<")) {
    return !VISIBLE_HTML_ELEMENT.test(trimmed) && !trimmed.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
  }
  return false;
}
