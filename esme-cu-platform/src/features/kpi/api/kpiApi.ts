import type { QueryClient } from '@tanstack/react-query';
import { QUERY_KEYS } from '../../../data/queryClient';
import type { KpiTargetsRepository } from '../../../data/repositories/types';
import type { KpiTarget } from '../../../types';

export const KPI_TARGETS_QUERY_KEY = QUERY_KEYS.kpiTargets;

export function syncKpiTargetsCache(queryClient: QueryClient, targets: KpiTarget[]): void {
  queryClient.setQueryData(KPI_TARGETS_QUERY_KEY, targets);
}

export function invalidateKpiTargets(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: KPI_TARGETS_QUERY_KEY });
}

export function fetchKpiTargets(repo: KpiTargetsRepository): Promise<KpiTarget[]> {
  return repo.list();
}

export function persistKpiTargetUpsert(
  repo: KpiTargetsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  input: { season: string; metric: string; target: number; actual?: number | null; source?: string | null },
  actorId: string | undefined,
  onProviderSaved: (saved: KpiTarget) => void,
): void {
  if (!providerMode) return;
  void repo
    .upsert(input, actorId)
    .then((saved) => {
      onProviderSaved(saved);
      void invalidateKpiTargets(queryClient);
    })
    .catch(() => {
      void invalidateKpiTargets(queryClient);
    });
}
