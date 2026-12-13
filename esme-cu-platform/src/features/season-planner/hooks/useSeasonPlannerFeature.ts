import { useEffect, useState } from 'react';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import type { RepositoryBundle } from '../../../data/repositories/types';
import { REFERENCE_SEASON_EVENTS } from '../../../data/referenceContent';
import type { Capability } from '../../../domain/roles';
import type { AuditLogItem, SeasonEvent } from '../../../types';
import {
  SEASON_EVENTS_QUERY_KEY,
  fetchSeasonEvents,
  persistSeasonEventCreate,
  persistSeasonEventRemove,
  persistSeasonEventUpdate,
  persistSeasonEventsBulk,
  syncSeasonEventsCache,
} from '../api/seasonPlannerApi';
import { computeMissingReferenceEvents } from '../domain/seasonPlannerHelpers';

export interface UseSeasonPlannerFeatureOptions {
  repositories: RepositoryBundle;
  queryClient: QueryClient;
  providerActive: boolean;
  readInitial: () => SeasonEvent[];
  persistLocal: (events: SeasonEvent[]) => void;
  guard: (capability: Capability, target?: { id?: string; committeeId?: string }) => void;
  logAction: (action: string, targetType: AuditLogItem['targetType'], targetId: string, details: string) => void;
}

export function useSeasonPlannerFeature({
  repositories,
  queryClient,
  providerActive,
  readInitial,
  persistLocal,
  guard,
  logAction,
}: UseSeasonPlannerFeatureOptions) {
  const [seasonEvents, setSeasonEvents] = useState<SeasonEvent[]>(readInitial);

  useEffect(() => {
    if (repositories.mode === 'local') {
      persistLocal(seasonEvents);
    }
  }, [seasonEvents, repositories.mode, persistLocal]);

  const seasonEventsQuery = useQuery({
    queryKey: SEASON_EVENTS_QUERY_KEY,
    queryFn: () => fetchSeasonEvents(repositories.seasonEvents),
    enabled: providerActive,
  });

  useEffect(() => {
    if (providerActive && seasonEventsQuery.data) {
      setSeasonEvents(seasonEventsQuery.data);
    }
  }, [providerActive, seasonEventsQuery.data]);

  const addSeasonEvent = (evtData: Omit<SeasonEvent, 'id'>) => {
    guard('events.write');
    const tempId = `evt_${Date.now()}`;
    const newEvt: SeasonEvent = { ...evtData, id: tempId };
    setSeasonEvents((prev) => {
      const nextList = [...prev, newEvt];
      syncSeasonEventsCache(queryClient, nextList);
      return nextList;
    });
    persistSeasonEventCreate(
      repositories.seasonEvents,
      queryClient,
      repositories.mode === 'provider',
      evtData,
      (saved) => setSeasonEvents((prev) => prev.map((e) => (e.id === tempId ? saved : e))),
    );
    logAction('Added Season Event', 'system', newEvt.id, `Added event: ${newEvt.title}`);
  };

  const updateSeasonEvent = (id: string, updates: Partial<SeasonEvent>) => {
    guard('events.write');
    setSeasonEvents((prev) => {
      const nextList = prev.map((e) => (e.id === id ? { ...e, ...updates } : e));
      syncSeasonEventsCache(queryClient, nextList);
      return nextList;
    });
    persistSeasonEventUpdate(
      repositories.seasonEvents,
      queryClient,
      repositories.mode === 'provider',
      id,
      updates,
    );
    logAction('Updated Season Event', 'system', id, `Updated season event: ${id}`);
  };

  const deleteSeasonEvent = (id: string) => {
    guard('events.write');
    const existing = seasonEvents.find((e) => e.id === id);
    if (!existing) throw new Error('That milestone is no longer in the plan — nothing was deleted.');
    setSeasonEvents((prev) => {
      const nextList = prev.filter((e) => e.id !== id);
      syncSeasonEventsCache(queryClient, nextList);
      return nextList;
    });
    persistSeasonEventRemove(repositories.seasonEvents, queryClient, repositories.mode === 'provider', id);
    logAction('Deleted Season Event', 'system', id, `Deleted season event: ${existing.title}`);
  };

  const loadReferenceSeasonPlan = () => {
    guard('events.write');
    const missing = computeMissingReferenceEvents(seasonEvents);
    const suffix = Date.now();
    const inserted = missing.map((e, i) => ({ ...e, id: `evt_${suffix}_${i}` }));
    setSeasonEvents((prev) => {
      const nextList = [...prev, ...inserted];
      syncSeasonEventsCache(queryClient, nextList);
      return nextList;
    });
    if (missing.length > 0) {
      const inputs = missing.map(({ id: _omit, ...rest }) => {
        void _omit;
        return rest;
      });
      persistSeasonEventsBulk(
        repositories.seasonEvents,
        queryClient,
        repositories.mode === 'provider',
        inputs,
        (saved) => {
          const tempIds = new Set(inserted.map((item) => item.id));
          setSeasonEvents((prev) => [...prev.filter((item) => !tempIds.has(item.id)), ...saved]);
        },
      );
    }
    logAction(
      'Loaded Reference Season Plan',
      'system',
      'season_events',
      `Copied the transcribed 2026–2027 milestone list into the planner as drafts (${missing.length} added, ${REFERENCE_SEASON_EVENTS.length - missing.length} already present)`,
    );
    return missing.length;
  };

  return {
    seasonEvents,
    setSeasonEvents,
    addSeasonEvent,
    updateSeasonEvent,
    deleteSeasonEvent,
    loadReferenceSeasonPlan,
  };
}
