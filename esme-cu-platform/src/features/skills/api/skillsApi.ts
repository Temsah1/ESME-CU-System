import type { QueryClient } from '@tanstack/react-query';
import { QUERY_KEYS } from '../../../data/queryClient';
import type { SkillsRepository } from '../../../data/repositories/types';
import type { SkillMatrixEntry } from '../../../types';

export const SKILLS_QUERY_KEY = QUERY_KEYS.skills;

export function syncSkillMatrixCache(queryClient: QueryClient, entries: SkillMatrixEntry[]): void {
  queryClient.setQueryData(SKILLS_QUERY_KEY, entries);
}

export function invalidateSkillsQuery(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: SKILLS_QUERY_KEY });
}

export function fetchSkillMatrix(repo: SkillsRepository): Promise<SkillMatrixEntry[]> {
  return repo.list();
}

export function persistSkillCreate(
  repo: SkillsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  input: Omit<SkillMatrixEntry, 'id'>,
  assessorId: string | undefined,
  onProviderSaved: (saved: SkillMatrixEntry) => void,
): void {
  if (!providerMode) return;
  void repo
    .create(input, assessorId)
    .then((saved) => {
      onProviderSaved(saved);
      void invalidateSkillsQuery(queryClient);
    })
    .catch(() => {
      void invalidateSkillsQuery(queryClient);
    });
}

export function persistSkillUpdate(
  repo: SkillsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  id: string,
  updates: Partial<SkillMatrixEntry>,
  assessorId: string | undefined,
): void {
  if (!providerMode) return;
  void repo.update(id, updates, assessorId).catch(() => {
    void invalidateSkillsQuery(queryClient);
  });
}
