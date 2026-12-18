// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { copyTextToClipboard } from "@/lib/clipboard";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Notice } from "@/features/auth/components/Notice";
import { useCurrentUser } from "@/features/notifications/api/use-current-user";
import { useCreateApiKey } from "@/features/settings/api/use-api-keys";
import type { ApiKey } from "@/types/api-key";

export interface SelectedKey {
  id: string;
  // Present only for a key minted in this session. An existing key's secret is
  // unrecoverable by design, so the connect step falls back to a placeholder.
  rawKey: string | null;
}

// The key name becomes the actor in activity history, so it is worth a default
// that reads like a person's tool rather than "key 3".
function defaultKeyName(name?: string, email?: string): string {
  const firstName = name?.trim().split(/\s+/)[0];
  const fallback = email?.split("@")[0];
  const identity = firstName || fallback;
  return identity ? `claude-code (${identity})` : "claude-code";
}

export function StepKey({
  existingKeys,
  selected,
  onSelect,
  onNext,
  onBack,
}: {
  existingKeys: ApiKey[];
  selected: SelectedKey | null;
  onSelect: (key: SelectedKey) => void;
  onNext: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const { data: user } = useCurrentUser();
  const createKey = useCreateApiKey();
  const [name, setName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [rawKey, setRawKey] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(existingKeys.length === 0);

  // /me resolves after first paint; seed the default then, but never clobber
  // what the user has already typed.
  useEffect(() => {
    if (nameEdited) return;
    setName(defaultKeyName(user?.name, user?.email));
  }, [user?.name, user?.email, nameEdited]);

  const create = () => {
    if (!name.trim()) return;
    // mutate, not mutateAsync: the mutation's own error state drives the
    // message, and an unawaited rejection here would surface as an unhandled
    // promise rejection rather than UI.
    createKey.mutate(
      { name: name.trim() },
      {
        onSuccess: (created) => {
          setRawKey(created.raw_key);
          onSelect({ id: created.id, rawKey: created.raw_key });
        },
      },
    );
  };

  if (rawKey) {
    return (
      <div className="space-y-4" data-testid="wizard-step-key">
        <RevealedKey rawKey={rawKey} />
        <DialogFooter>
          <Button onClick={onNext} data-testid="wizard-next">
            {t("mcpOnboarding.next")}
          </Button>
        </DialogFooter>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="wizard-step-key">
      <p className="text-body text-ink-2">{t("mcpOnboarding.keyIntro")}</p>

      {existingKeys.length > 0 ? (
        <ExistingKeys
          keys={existingKeys}
          selectedId={creatingNew ? null : (selected?.id ?? null)}
          onPick={(key) => {
            setCreatingNew(false);
            onSelect({ id: key.id, rawKey: null });
          }}
        />
      ) : null}

      {creatingNew || existingKeys.length === 0 ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            create();
          }}
        >
          <div>
            <label
              htmlFor="wizard-key-name"
              className="mb-[6px] block text-small font-semibold text-foreground"
            >
              {t("mcpOnboarding.keyNameLabel")}
            </label>
            <Input
              id="wizard-key-name"
              data-testid="wizard-key-name"
              aria-describedby="wizard-key-name-hint"
              className="h-[40px] text-body md:text-body"
              value={name}
              onChange={(event) => {
                setNameEdited(true);
                setName(event.target.value);
              }}
              placeholder={t("mcpOnboarding.keyNamePlaceholder")}
            />
            <p id="wizard-key-name-hint" className="mt-[6px] text-fine text-muted-foreground">
              {t("mcpOnboarding.keyIdentityHint")}
            </p>
          </div>
          {createKey.isError ? (
            <Notice testId="wizard-key-error">{t("mcpOnboarding.keyCreateError")}</Notice>
          ) : null}
          <Button
            type="submit"
            disabled={!name.trim() || createKey.isPending}
            data-testid="wizard-create-key"
          >
            {createKey.isPending
              ? t("mcpOnboarding.keyCreatingAction")
              : createKey.isError
                ? t("mcpOnboarding.keyRetryAction")
                : t("mcpOnboarding.keyCreateAction")}
          </Button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setCreatingNew(true)}
          data-testid="wizard-create-new-key"
          className="rounded-sm text-body font-medium text-foreground underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("mcpOnboarding.keyCreateNewAction")}
        </button>
      )}

      <DialogFooter>
        <Button variant="outline" onClick={onBack} data-testid="wizard-back">
          {t("mcpOnboarding.back")}
        </Button>
        <Button onClick={onNext} disabled={!selected} data-testid="wizard-next">
          {t("mcpOnboarding.next")}
        </Button>
      </DialogFooter>
    </div>
  );
}

function ExistingKeys({
  keys,
  selectedId,
  onPick,
}: {
  keys: ApiKey[];
  selectedId: string | null;
  onPick: (key: ApiKey) => void;
}) {
  const { t } = useTranslation();

  return (
    <div>
      <h3 className="font-display text-lead leading-[21px] font-semibold text-foreground">
        {t("mcpOnboarding.keyExistingHeading")}
      </h3>
      <p className="mt-1 text-small text-muted-foreground">
        {t("mcpOnboarding.keyExistingHint")}
      </p>
      <ul role="list" className="mt-2.5 border-t border-border">
        {keys.map((key) => {
          const picked = selectedId === key.id;
          return (
            <li key={key.id} className="border-b border-border">
              {/* The pick shows by fill, control boundary and weight, plus the check. */}
              <button
                type="button"
                onClick={() => onPick(key)}
                data-testid={`wizard-pick-key-${key.id}`}
                aria-pressed={picked}
                className={cn(
                  "flex min-h-[44px] w-full items-center justify-between gap-3 rounded-sm px-2.5 py-2 text-left transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  picked ? "bg-surface-2 shadow-[inset_0_0_0_1px_var(--color-control)]" : "hover:bg-surface-1",
                )}
              >
                <span className="min-w-0">
                  <span className={cn("block truncate text-body text-foreground", picked ? "font-bold" : "font-medium")}>
                    {key.name}
                  </span>
                  <span className="block font-data text-figure tracking-[-0.01em] text-muted-foreground">
                    {key.key_prefix}…
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-small text-muted-foreground">
                    {t("mcpOnboarding.keyCreatedOn", {
                      date: formatDate(key.created_at),
                    })}
                  </span>
                  {picked ? <Check className="size-4 text-foreground" aria-hidden /> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function RevealedKey({ rawKey }: { rawKey: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(resetTimer.current), []);

  const copy = async () => {
    const copiedSuccessfully = await copyTextToClipboard(rawKey);
    if (!copiedSuccessfully) return;
    setCopied(true);
    resetTimer.current = setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-3">
      <h3 className="font-display text-lead leading-[21px] font-semibold text-foreground">
        {t("mcpOnboarding.keyRevealTitle")}
      </h3>
      <div className="flex items-center gap-2">
        <code
          data-testid="wizard-raw-key"
          className="flex-1 overflow-x-auto rounded-sm bg-surface-1 px-3 py-2.5 font-mono text-figure select-all shadow-[inset_0_0_0_1px_var(--color-control)]"
        >
          {rawKey}
        </code>
        <Button
          variant="outline"
          size="icon"
          onClick={copy}
          className="size-[40px] shrink-0"
          aria-label={t("a11y.mcpOnboarding.copyApiKey")}
        >
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        </Button>
        <span aria-live="polite" className="sr-only">
          {copied ? t("mcpOnboarding.copied") : ""}
        </span>
      </div>
      <Notice kind="waiting" className="text-body font-medium">
        {t("mcpOnboarding.keyRevealWarning")}
      </Notice>
    </div>
  );
}
