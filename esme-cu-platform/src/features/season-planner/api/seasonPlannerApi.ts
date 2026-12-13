import type { QueryClient } from '@tanstack/react-query';
import { QUERY_KEYS } from '../../../data/queryClient';
import type { SeasonEventsRepository } from '../../../data/repositories/types';
import type { SeasonEvent } from '../../../types';

export const SEASON_EVENTS_QUERY_KEY = QUERY_KEYS.seasonEvents;

export function syncSeasonEventsCache(queryClient: QueryClient, events: SeasonEvent[]): void {
  queryClient.setQueryData(SEASON_EVENTS_QUERY_KEY, events);
}

export function invalidateSeasonEvents(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: SEASON_EVENTS_QUERY_KEY });
}

export function fetchSeasonEvents(repo: SeasonEventsRepository): Promise<SeasonEvent[]> {
  return repo.list();
}

export function persistSeasonEventCreate(
  repo: SeasonEventsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  input: Omit<SeasonEvent, 'id'>,
  onProviderSaved: (saved: SeasonEvent) => void,
): void {
  if (!providerMode) return;
  void repo
    .create(input)
    .then((saved) => {
      onProviderSaved(saved);
      void invalidateSeasonEvents(queryClient);
    })
    .catch(() => {
      void invalidateSeasonEvents(queryClient);
    });
}

export function persistSeasonEventUpdate(
  repo: SeasonEventsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  id: string,
  updates: Partial<SeasonEvent>,
): void {
  if (!providerMode) return;
  void repo.update(id, updates).catch(() => {
    void invalidateSeasonEvents(queryClient);
  });
}

export function persistSeasonEventRemove(
  repo: SeasonEventsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  id: string,
): void {
  if (!providerMode) return;
  void repo.remove(id).catch(() => {
    void invalidateSeasonEvents(queryClient);
  });
}

export function persistSeasonEventsBulk(
  repo: SeasonEventsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  inputs: Omit<SeasonEvent, 'id'>[],
  onProviderSaved: (saved: SeasonEvent[]) => void,
): void {
  if (!providerMode) return;
  void repo
    .bulkCreate(inputs)
    .then((saved) => {
      onProviderSaved(saved);
      void invalidateSeasonEvents(queryClient);
    })
    .catch(() => {
      void invalidateSeasonEvents(queryClient);
    });
}
