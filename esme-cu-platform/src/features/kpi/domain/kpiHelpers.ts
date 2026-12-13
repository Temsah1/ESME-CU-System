import type { KpiTarget } from '../../../types';

export function computeKpiAttainmentPercent(item: KpiTarget): number | null {
  if (item.actual === null || item.actual === undefined || item.target <= 0) return null;
  return Math.round((item.actual / item.target) * 100);
}
