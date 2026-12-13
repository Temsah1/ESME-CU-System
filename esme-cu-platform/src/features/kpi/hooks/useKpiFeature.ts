import { useEffect, useState } from 'react';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import type { RepositoryBundle } from '../../../data/repositories/types';
import type { Capability } from '../../../domain/roles';
import type { AuditLogItem, KpiTarget, User } from '../../../types';
import {
  KPI_TARGETS_QUERY_KEY,
  fetchKpiTargets,
  persistKpiTargetUpsert,
  syncKpiTargetsCache,
} from '../api/kpiApi';

export interface UseKpiFeatureOptions {
  repositories: RepositoryBundle;
  queryClient: QueryClient;
  providerActive: boolean;
  currentUser: User | null;
  readInitial: () => KpiTarget[];
  persistLocal: (targets: KpiTarget[]) => void;
  guard: (capability: Capability, target?: { id?: string; committeeId?: string }) => void;
  logAction: (action: string, targetType: AuditLogItem['targetType'], targetId: string, details: string) => void;
}

export function useKpiFeature({
  repositories,
  queryClient,
  providerActive,
  currentUser,
  readInitial,
  persistLocal,
  guard,
  logAction,
}: UseKpiFeatureOptions) {
  const [kpiTargets, setKpiTargets] = useState<KpiTarget[]>(readInitial);

  useEffect(() => {
    if (repositories.mode === 'local') persistLocal(kpiTargets);
  }, [kpiTargets, repositories.mode, persistLocal]);

  const kpiTargetsQuery = useQuery({
    queryKey: KPI_TARGETS_QUERY_KEY,
    queryFn: () => fetchKpiTargets(repositories.kpiTargets),
    enabled: providerActive,
  });

  useEffect(() => {
    if (providerActive && kpiTargetsQuery.data) {
      setKpiTargets(kpiTargetsQuery.data);
    }
  }, [providerActive, kpiTargetsQuery.data]);

  const upsertKpiTarget = (input: {
    season: string;
    metric: string;
    target: number;
    actual?: number | null;
    source?: string | null;
  }) => {
    guard('analytics.configure');
    const season = input.season.trim();
    const metric = input.metric.trim();
    if (!season || !metric) throw new Error('Season and metric name are required.');
    if (!(input.target > 0)) throw new Error('KPI target must be greater than zero.');

    const existing = kpiTargets.find((k) => k.season === season && k.metric === metric);
    const optimistic: KpiTarget = existing
      ? {
          ...existing,
          target: input.target,
          actual: input.actual !== undefined ? input.actual : existing.actual,
          source: input.source ?? existing.source,
          measuredAt: input.actual !== undefined ? new Date().toISOString() : existing.measuredAt,
        }
      : {
          id: `kpi_${Date.now()}`,
          season,
          metric,
          target: input.target,
          actual: input.actual ?? null,
          source: input.source ?? 'dashboard',
          measuredAt: input.actual !== undefined && input.actual !== null ? new Date().toISOString() : null,
        };

    setKpiTargets((prev) => {
      const nextList = existing ? prev.map((k) => (k.id === existing.id ? optimistic : k)) : [...prev, optimistic];
      syncKpiTargetsCache(queryClient, nextList);
      return nextList;
    });

    persistKpiTargetUpsert(
      repositories.kpiTargets,
      queryClient,
      repositories.mode === 'provider',
      { ...input, season, metric },
      currentUser?.id,
      (saved) => {
        setKpiTargets((prev) => prev.map((k) => (k.id === optimistic.id ? saved : k)));
      },
    );

    logAction('Updated KPI Target', 'system', `${season}:${metric}`, `Target ${input.target}${input.actual !== undefined && input.actual !== null ? `, actual ${input.actual}` : ''}`);
  };

  return {
    kpiTargets,
    setKpiTargets,
    upsertKpiTarget,
  };
}
