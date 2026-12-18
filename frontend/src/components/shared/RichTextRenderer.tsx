// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { MediaImage } from "@/extensions/media-image";
import Link from "@tiptap/extension-link";
import { Table, TableRow, TableCell, TableHeader } from "@tiptap/extension-table";
import { FileAttachment } from "@/extensions/file-attachment";
import { Checklist, ChecklistItem } from "@/extensions/checklist";
import { MermaidCodeBlock } from "@/extensions/mermaid-code-block";
import { Mention } from "@/components/shared/editor/mention-extension";
import { cn } from "@/lib/utils";
import { parseContent } from "@/lib/editor-utils";

interface RichTextRendererProps {
  content: string;
  className?: string;
  /** tiptap makes the surface a textbox, and a textbox needs a name ("Note text"). */
  ariaLabel?: string;
}

export function RichTextRenderer({ content, className, ariaLabel }: RichTextRendererProps) {
  const editor = useEditor({
    editorProps: {
      // Passing attributes drops tiptap's own role, so it is restated here.
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-readonly": "true",
        ...(ariaLabel ? { "aria-label": ariaLabel } : {}),
      },
    },
    extensions: [
      // codeBlock is disabled here and re-added as MermaidCodeBlock so
      // read-only surfaces (card descriptions, note bodies) draw diagrams too.
      // This list has no mechanical link to the editor's — keep them in step.
      StarterKit.configure({
        // tabindex -1: a reading outline can move focus to a heading; never a tab stop.
        // The scroll margin stops it clear of a sheet's close control, its outline whole.
        heading: { levels: [1, 2, 3], HTMLAttributes: { tabindex: "-1", class: "scroll-mt-[48px]" } },
        link: false,
        codeBlock: false,
      }),
      MermaidCodeBlock,
      MediaImage.configure({ inline: false }),
      Link.configure({ openOnClick: true }),
      FileAttachment,
      Table,
      TableRow,
      TableCell,
      TableHeader,
      // Boxes render disabled here (see ChecklistItem's node view): viewers
      // see the state, only an editor can change it.
      Checklist,
      ChecklistItem,
      // Display-only: renders mention chips identically; no buildRenderer ⇒ no
      // suggestion plugin (read-only view never opens the picker).
      Mention,
    ],
    content: parseContent(content),
    editable: false,
    immediatelyRender: false,
  });

  if (!editor) return null;

  return (
    <EditorContent
      editor={editor}
      className={cn("tiptap-editor text-body", className)}
    />
  );
}
