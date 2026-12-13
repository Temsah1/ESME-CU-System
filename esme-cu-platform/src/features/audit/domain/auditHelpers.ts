import { AUDIT_RETENTION, appendAuditEntry } from '../../../domain/audit';
import type { AuditLogItem } from '../../../types';

export { AUDIT_RETENTION, appendAuditEntry };

export function mergeAuditLogs(localEntries: AuditLogItem[], serverEntries: AuditLogItem[]): AuditLogItem[] {
  if (serverEntries.length === 0) return localEntries;
  const seen = new Set(serverEntries.map((e) => e.id));
  const localOnly = localEntries.filter((e) => !seen.has(e.id));
  return [...serverEntries, ...localOnly].slice(0, 500);
}
