import type { QueryClient } from '@tanstack/react-query';
import { QUERY_KEYS } from '../../../data/queryClient';
import type { AuditRepository } from '../../../data/repositories/types';
import type { AuditLogItem } from '../../../types';

export const AUDIT_QUERY_KEY = QUERY_KEYS.auditLog;

export function fetchAuditLogs(repo: AuditRepository, limit = 200): Promise<AuditLogItem[]> {
  return repo.list(limit);
}

export function invalidateAuditLog(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: AUDIT_QUERY_KEY });
}
