// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api";
import { skillKeys } from "@/lib/query-keys";
import type {
  BoardSkillBinding,
  BoardSkillBindingList,
  BoardSkillBindingRowList,
  Skill,
  SkillBindingUpdate,
  SkillCatalogResponse,
  SkillDetail,
  SkillDiff,
  SkillBinaryFile,
  SkillFileInput,
  SkillListResponse,
  SkillVersionDetail,
  SkillVersionHistoryEntry,
  SkillVersionMeta,
  SkillVersionPage,
} from "@/types/skill";

function getBasePath(slug: string) {
  return `/workspaces/${slug}/skills`;
}

function getVersionPath(slug: string, skillSlug: string, version: number) {
  return `${getBasePath(slug)}/${skillSlug}/versions/${version}`;
}

// Download hrefs are followed by the browser, not by axios, so they carry the
// API base themselves.
function toDownloadUrl(apiPath: string) {
  return `${api.defaults.baseURL ?? ""}${apiPath}`;
}

export function skillVersionExportUrl(
  slug: string,
  skillSlug: string,
  version: number,
) {
  return toDownloadUrl(`${getVersionPath(slug, skillSlug, version)}/export`);
}

export function skillVersionFileUrl(
  slug: string,
  skillSlug: string,
  version: number,
  filePath: string,
) {
  // Segment by segment: the slashes are the route, while a "#" or "?" left
  // raw inside a file name would cut the URL short.
  const encodedFilePath = filePath.split("/").map(encodeURIComponent).join("/");
  return toDownloadUrl(
    `${getVersionPath(slug, skillSlug, version)}/files/${encodedFilePath}`,
  );
}

/** The entry to send for a file held in the editor. A binary file goes back
 * as a reference to its digest: the browser never held its bytes, and the
 * backend rejects an entry that carries more than one of content and sha256. */
export function toSentFile(
  file: SkillBinaryFile | SkillFileInput,
): SkillFileInput {
  const executable = file.executable ? { executable: true } : {};
  if ("sha256" in file) {
    return { path: file.path, sha256: file.sha256, binary: true, ...executable };
  }
  return { path: file.path, content: file.content, ...executable };
}

export function useSkills(
  slug: string,
  options?: { enabled?: boolean; includeArchived?: boolean },
) {
  const includeArchived = options?.includeArchived ?? false;
  return useQuery({
    // Distinct cache entries: the live-only and include-archived lists must
    // never serve each other's rows.
    queryKey: includeArchived
      ? skillKeys.archivedList(slug)
      : skillKeys.all(slug),
    enabled: options?.enabled ?? true,
    queryFn: async () => {
      const { data } = await api.get<SkillListResponse>(
        includeArchived
          ? `${getBasePath(slug)}?include_archived=true`
          : getBasePath(slug),
      );
      return data;
    },
    placeholderData: (prev) => prev,
  });
}

export function useArchiveSkill(slug: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (skillSlug: string) => {
      const { data } = await api.post<SkillDetail>(
        `${getBasePath(slug)}/${skillSlug}/archive`,
      );
      return data;
    },
    onSuccess: (_data, skillSlug) => {
      queryClient.invalidateQueries({ queryKey: skillKeys.all(slug) });
      queryClient.invalidateQueries({
        queryKey: skillKeys.detail(slug, skillSlug),
      });
    },
  });
}

export function useUnarchiveSkill(slug: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (skillSlug: string) => {
      const { data } = await api.post<SkillDetail>(
        `${getBasePath(slug)}/${skillSlug}/unarchive`,
      );
      return data;
    },
    onSuccess: (_data, skillSlug) => {
      queryClient.invalidateQueries({ queryKey: skillKeys.all(slug) });
      queryClient.invalidateQueries({
        queryKey: skillKeys.detail(slug, skillSlug),
      });
    },
  });
}

export function useSkill(slug: string, skillSlug: string | null) {
  return useQuery({
    queryKey: skillKeys.detail(slug, skillSlug ?? ""),
    enabled: Boolean(skillSlug),
    queryFn: async () => {
      const { data } = await api.get<SkillDetail>(
        `${getBasePath(slug)}/${skillSlug}`,
      );
      return data;
    },
  });
}

export function useSkillVersion(
  slug: string,
  skillSlug: string | null,
  version: number | null,
) {
  return useQuery({
    queryKey: skillKeys.version(slug, skillSlug ?? "", version ?? 0),
    enabled: Boolean(skillSlug) && version !== null,
    queryFn: async () => {
      const { data } = await api.get<SkillVersionDetail>(
        `${getBasePath(slug)}/${skillSlug}/versions/${version}`,
        // Without it the backend answers 409 for a version with binary files.
        { params: { binary: "manifest" } },
      );
      return data;
    },
  });
}

export function useSkillCatalog(slug: string) {
  return useQuery({
    queryKey: skillKeys.catalog(slug),
    queryFn: async () => {
      const { data } = await api.get<SkillCatalogResponse>(
        `/workspaces/${slug}/skill-catalog`,
      );
      return data;
    },
    placeholderData: (prev) => prev,
  });
}

export function useActivateCatalogSkill(slug: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (catalogId: string) => {
      const { data } = await api.post<SkillDetail>(
        `/workspaces/${slug}/skill-catalog/${catalogId}/activate`,
      );
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: skillKeys.all(slug) });
      queryClient.invalidateQueries({ queryKey: skillKeys.catalog(slug) });
    },
  });
}

export function useCreateSkill(slug: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      slug: string;
      files: SkillFileInput[];
    }) => {
      const response = await api.post<Skill>(getBasePath(slug), payload);
      // Idempotent-on-slug endpoint: 201 created a skill, 200 returned the
      // one that already owned the slug — callers must not report success.
      return { skill: response.data, created: response.status === 201 };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: skillKeys.all(slug) });
    },
  });
}

export function useCreateSkillVersion(slug: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      skillSlug,
      files,
    }: {
      skillSlug: string;
      files: SkillFileInput[];
    }) => {
      const { data } = await api.post<SkillVersionMeta>(
        `${getBasePath(slug)}/${skillSlug}/versions`,
        { files },
      );
      return data;
    },
    onSuccess: (_data, { skillSlug }) => {
      queryClient.invalidateQueries({ queryKey: skillKeys.all(slug) });
      queryClient.invalidateQueries({
        queryKey: skillKeys.detail(slug, skillSlug),
      });
    },
  });
}

export function usePublishSkillVersion(slug: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      skillSlug,
      version,
    }: {
      skillSlug: string;
      version: number;
    }) => {
      const { data } = await api.post<SkillVersionMeta>(
        `${getBasePath(slug)}/${skillSlug}/versions/${version}/publish`,
      );
      return data;
    },
    onSuccess: (_data, { skillSlug }) => {
      queryClient.invalidateQueries({ queryKey: skillKeys.all(slug) });
      queryClient.invalidateQueries({
        queryKey: skillKeys.detail(slug, skillSlug),
      });
    },
  });
}

/** Every version of a skill, newest first, one page at a time. Consumers
 * flatten the pages and call `fetchNextPage` for older versions. */
export function useSkillVersionHistory(slug: string, skillSlug: string) {
  return useInfiniteQuery({
    queryKey: skillKeys.versionHistory(slug, skillSlug),
    queryFn: async ({ pageParam }) => {
      const { data } = await api.get<SkillVersionPage>(
        `${getBasePath(slug)}/${skillSlug}/versions`,
        { params: pageParam ? { before_version: pageParam } : undefined },
      );
      return data;
    },
    initialPageParam: null as number | null,
    getNextPageParam: (lastPage) => lastPage.next_before_version,
  });
}

export function useSkillVersionDiff(
  slug: string,
  skillSlug: string,
  fromVersion: number,
  toVersion: number,
) {
  return useQuery({
    queryKey: skillKeys.diff(slug, skillSlug, fromVersion, toVersion),
    // Versions start at 1 and the endpoint rejects anything lower, so the
    // first version has no predecessor to ask about.
    enabled: fromVersion >= 1,
    queryFn: async () => {
      const { data } = await api.get<SkillDiff>(
        `${getBasePath(slug)}/${skillSlug}/diff`,
        { params: { from_version: fromVersion, to_version: toVersion } },
      );
      return data;
    },
  });
}

export function useRestoreSkillVersion(slug: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      skillSlug,
      version,
      reason,
    }: {
      skillSlug: string;
      version: number;
      reason?: string;
    }) => {
      const response = await api.post<SkillVersionHistoryEntry>(
        `${getBasePath(slug)}/${skillSlug}/versions/${version}/restore`,
        reason ? { reason } : undefined,
      );
      // Idempotent endpoint: 201 published a new version, 200 returned the
      // latest published one because it already carries the same content.
      return { version: response.data, restored: response.status === 201 };
    },
    // The detail invalidation covers the version history nested under it.
    onSuccess: (_data, { skillSlug }) => {
      queryClient.invalidateQueries({ queryKey: skillKeys.all(slug) });
      queryClient.invalidateQueries({
        queryKey: skillKeys.detail(slug, skillSlug),
      });
    },
  });
}

function getBoardSkillsPath(slug: string, boardId: string) {
  return `/workspaces/${slug}/boards/${boardId}/skills`;
}

export function useBoardSkills(
  slug: string,
  boardId: string,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: skillKeys.byBoard(slug, boardId),
    enabled: options?.enabled ?? true,
    queryFn: async () => {
      const { data } = await api.get<BoardSkillBindingList>(
        getBoardSkillsPath(slug, boardId),
      );
      return data;
    },
  });
}

/** RAW bindings — every row an operator configured, including disabled ones
 * and ones that resolve to nothing. `useBoardSkills` (the effective set) drops
 * both, which is right for a runner and wrong for a settings UI. */
export function useBoardSkillBindings(
  slug: string,
  boardId: string,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: skillKeys.bindingsByBoard(slug, boardId),
    enabled: options?.enabled ?? true,
    queryFn: async () => {
      const { data } = await api.get<BoardSkillBindingRowList>(
        `${getBoardSkillsPath(slug, boardId)}/bindings`,
      );
      return data;
    },
  });
}

export function useSetSkillBinding(slug: string, boardId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      skillSlug,
      ...payload
    }: SkillBindingUpdate & { skillSlug: string }) => {
      const { data } = await api.put<BoardSkillBinding>(
        `${getBoardSkillsPath(slug, boardId)}/${skillSlug}`,
        payload,
      );
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: skillKeys.byBoard(slug, boardId),
      });
      queryClient.invalidateQueries({
        queryKey: skillKeys.bindingsByBoard(slug, boardId),
      });
    },
  });
}

export function useUnbindSkill(slug: string, boardId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (skillSlug: string) => {
      await api.delete(`${getBoardSkillsPath(slug, boardId)}/${skillSlug}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: skillKeys.byBoard(slug, boardId),
      });
      queryClient.invalidateQueries({
        queryKey: skillKeys.bindingsByBoard(slug, boardId),
      });
    },
  });
}
