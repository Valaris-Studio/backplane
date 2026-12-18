// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useRef, useState } from "react";
import type { Note } from "@/types/note";
import { useTranslation } from "react-i18next";
import { HelpCircle } from "lucide-react";
import { useCreateNote } from "../api/use-notes";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RichTextEditor } from "@/components/shared/RichTextEditor";
import { RichTooltip } from "@/components/ui/rich-tooltip";

interface CreateNoteDialogProps {
  slug: string;
  boardId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onContinue?: (note: Note) => void;
}

export function CreateNoteDialog({
  slug,
  boardId,
  open,
  onOpenChange,
  onContinue,
}: CreateNoteDialogProps) {
  const { t } = useTranslation();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const createNote = useCreateNote(slug, boardId);

  const submitting = useRef(false);
  function create(continueEditing: boolean) {
    if (!title.trim() || submitting.current) return;
    submitting.current = true;
    createNote.mutate(
      { title: title.trim(), content },
      {
        onSuccess: (note) => {
          submitting.current = false;
          setTitle("");
          setContent("");
          onOpenChange(false);
          if (continueEditing) onContinue?.(note);
        },
        onError: () => { submitting.current = false; },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!submitting.current) onOpenChange(next); }}>
      <DialogContent className="max-w-2xl">
        <form onSubmit={(e) => { e.preventDefault(); create(true); }} className="space-y-5">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-1.5">
              {t("notes.newNote")}
              <RichTooltip i18nKey="workspace.notes.scope" side="right">
                <HelpCircle
                  aria-label={t("notes.scopeHelp")}
                  className="h-3.5 w-3.5 text-muted-foreground"
                />
              </RichTooltip>
            </DialogTitle>
            <DialogDescription>{t("notes.subtitle")}</DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            <div className="space-y-2">
              <label className="text-body font-medium">{t("cards.titleLabel")}</label>
              <Input
                disabled={createNote.isPending}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("notes.titlePlaceholder")}
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <label className="text-body font-medium">{t("cards.descriptionLabel")}</label>
              <RichTextEditor
                editable={!createNote.isPending}
                content={content}
                onChange={setContent}
                placeholder={t("notes.contentOptionalPlaceholder")}
                workspaceSlug={slug}
              />
            </div>
          </div>

          {createNote.isError && <p role="alert" className="text-body text-destructive">{t("notes.saveFailed")}</p>}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-5">
            {onContinue && (
              <Button type="button" variant="ghost" size="sm" className="px-2 max-sm:min-h-[44px]" disabled={!title.trim() || createNote.isPending} onClick={() => create(false)}>
                {t("notes.createAndClose")}
              </Button>
            )}
            <Button type="submit" className="max-sm:min-h-[44px]" disabled={!title.trim() || createNote.isPending}>
              {t("common.create")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
