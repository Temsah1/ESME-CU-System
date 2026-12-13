import { useCallback, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { RepositoryBundle } from '../../../data/repositories/types';
import { hasCapability, type Role } from '../../../domain/roles';
import type { AuditLogItem, User } from '../../../types';
import { AUDIT_QUERY_KEY, fetchAuditLogs } from '../api/auditApi';
import { appendAuditEntry, mergeAuditLogs } from '../domain/auditHelpers';

export interface UseAuditFeatureOptions {
  repositories: RepositoryBundle;
  providerActive: boolean;
  currentUser: User | null;
  readInitial: () => AuditLogItem[];
  persistLocal: (logs: AuditLogItem[]) => void;
  stamp: () => string;
}

export function useAuditFeature({
  repositories,
  providerActive,
  currentUser,
  readInitial,
  persistLocal,
  stamp,
}: UseAuditFeatureOptions) {
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>(readInitial);

  useEffect(() => {
    persistLocal(auditLogs);
  }, [auditLogs, persistLocal]);

  const canReadServerAudit = providerActive && Boolean(currentUser && hasCapability(currentUser.role, 'audit.read'));
  const auditQuery = useQuery({
    queryKey: AUDIT_QUERY_KEY,
    queryFn: () => fetchAuditLogs(repositories.audit),
    enabled: canReadServerAudit,
  });

  useEffect(() => {
    if (canReadServerAudit && auditQuery.data && auditQuery.data.length > 0) {
      setAuditLogs((prev) => mergeAuditLogs(prev, auditQuery.data));
    }
  }, [canReadServerAudit, auditQuery.data]);

  const logAction = useCallback(
    (
      action: string,
      targetType: AuditLogItem['targetType'],
      targetId: string,
      details: string,
      evidence?: Pick<AuditLogItem, 'outcome' | 'previousRole' | 'newRole' | 'reason'>,
    ) => {
      if (!currentUser) return;
      const entry: AuditLogItem = {
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        actorId: currentUser.id,
        actorName: currentUser.name,
        actorRole: currentUser.role,
        action,
        targetType,
        targetId,
        details,
        timestamp: stamp(),
        ...evidence,
      };
      setAuditLogs((prev) => appendAuditEntry(prev, entry));
    },
    [currentUser, stamp],
  );

  const logRefusal = useCallback(
    (action: string, targetId: string, reason: string, roles?: { previousRole: Role; newRole: Role }) => {
      logAction(action, 'user', targetId, `Refused: ${reason}`, {
        outcome: 'denied',
        reason,
        ...(roles ? { previousRole: roles.previousRole, newRole: roles.newRole } : {}),
      });
    },
    [logAction],
  );

  return {
    auditLogs,
    setAuditLogs,
    logAction,
    logRefusal,
  };
}
