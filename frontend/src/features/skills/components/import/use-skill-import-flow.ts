// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useRef, useState } from "react";
import {
  isSkillImportReceipt,
  type SkillImportAnswer,
  type SkillImportCandidate,
  type SkillImportReceipt,
} from "@/types/skill";
import { useDiscoverSkills, useImportSkill } from "../../api/use-skill-import";

/** Where a request reads from: what is sent, and how to name it on screen. */
export interface ImportTarget {
  source: string;
  ref: string | null;
  // owner/repo, for copy. `source` may be a whole link.
  repository: string;
  // The ref the person named, wherever it travels, for refusals about it.
  refName: string | null;
}

export type ImportRequest =
  | ({ kind: "list" } & ImportTarget)
  | ({
      kind: "import";
      // Absent only for a link that already names the skill folder.
      path?: string;
      slug?: string;
      exclude?: string[];
      skillName: string;
    } & ImportTarget);

export type SkillImportRequest = Extract<ImportRequest, { kind: "import" }>;

export interface ImportFailure {
  request: ImportRequest;
  error: unknown;
  failedAt: number;
}

export interface ImportListing {
  target: ImportTarget;
  commit: string;
  candidates: SkillImportCandidate[];
  candidatesTotal: number;
  // Distinguishes two listings of the same repository, so a fresh one never
  // inherits the pick made in the last.
  sequence: number;
}

export interface LandedImport {
  receipt: SkillImportReceipt;
  repository: string;
}

export type ImportStep = "source" | "pick" | "review";

function targetOf({ source, ref, repository, refName }: ImportTarget) {
  return { source, ref, repository, refName };
}

/**
 * The three-step import as one state machine. Every request spends a unit of
 * the person's import budget, so nothing here sends one on its own: only
 * `start` and `retry` do, and never while another is in flight.
 */
export function useSkillImportFlow(workspaceSlug: string) {
  const discoverSkills = useDiscoverSkills(workspaceSlug);
  const importSkill = useImportSkill(workspaceSlug);

  const [step, setStep] = useState<ImportStep>("source");
  const [pending, setPending] = useState<ImportRequest | null>(null);
  const [failure, setFailure] = useState<ImportFailure | null>(null);
  const [listing, setListing] = useState<ImportListing | null>(null);
  const [landed, setLanded] = useState<LandedImport | null>(null);

  // An answer is applied only if no cancel, close or newer request came after
  // the request that asked for it.
  const currentAttempt = useRef(0);
  const inFlight = useRef(false);
  const listingAbort = useRef<AbortController | null>(null);
  const listingCount = useRef(0);

  function applyAnswer(request: ImportRequest, answer: SkillImportAnswer) {
    if (isSkillImportReceipt(answer)) {
      setLanded({ receipt: answer, repository: request.repository });
      setStep("review");
      return;
    }
    listingCount.current += 1;
    setListing({
      target: targetOf(request),
      commit: answer.commit,
      candidates: answer.candidates,
      candidatesTotal: answer.candidates_total,
      sequence: listingCount.current,
    });
    setStep("pick");
  }

  async function start(request: ImportRequest) {
    if (inFlight.current) return;
    inFlight.current = true;
    const attempt = ++currentAttempt.current;
    setPending(request);
    setFailure(null);

    try {
      let answer: SkillImportAnswer;
      if (request.kind === "list") {
        // Only a listing is abortable: it writes nothing. An import may land
        // on the server whatever the browser does with the request.
        const abort = new AbortController();
        listingAbort.current = abort;
        answer = await discoverSkills.mutateAsync({
          source: request.source,
          ref: request.ref,
          signal: abort.signal,
        });
      } else {
        answer = await importSkill.mutateAsync({
          source: request.source,
          ref: request.ref,
          path: request.path,
          slug: request.slug,
          exclude: request.exclude,
        });
      }
      if (attempt === currentAttempt.current) applyAnswer(request, answer);
    } catch (error) {
      if (attempt === currentAttempt.current) {
        setFailure({ request, error, failedAt: Date.now() });
      }
    } finally {
      if (attempt === currentAttempt.current) {
        inFlight.current = false;
        setPending(null);
      }
    }
  }

  /** Drops whatever is in flight: its answer, if one comes, is ignored. */
  function abandonPending() {
    currentAttempt.current += 1;
    inFlight.current = false;
    listingAbort.current?.abort();
    listingAbort.current = null;
    setPending(null);
  }

  return {
    step,
    pending,
    failure,
    listing,
    landed,
    start,
    retry: () => {
      if (failure) void start(failure.request);
    },
    abandonPending,
    clearFailure: () => setFailure(null),
    backToSource: () => {
      setFailure(null);
      setStep("source");
    },
  };
}

export type SkillImportFlow = ReturnType<typeof useSkillImportFlow>;
