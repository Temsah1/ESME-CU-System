import { REFERENCE_SEASON_EVENTS } from '../../../data/referenceContent';
import type { SeasonEvent } from '../../../types';

export function computeMissingReferenceEvents(existing: SeasonEvent[]): SeasonEvent[] {
  const known = new Set(existing.map((e) => e.title.trim().toLowerCase()));
  return REFERENCE_SEASON_EVENTS.filter((e) => !known.has(e.title.trim().toLowerCase()));
}
