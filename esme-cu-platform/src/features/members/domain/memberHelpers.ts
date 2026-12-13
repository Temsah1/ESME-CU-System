import type { AccountStatus } from '../../../domain/accountState';
import { repairStoredStatus } from '../../../domain/accountState';
import type { Role } from '../../../domain/roles';
import type { User } from '../../../types';

export function normalizeStoredUsers(rows: unknown[]): User[] {
  return rows
    .map((row) =>
      row && typeof row === 'object'
        ? ({ ...(row as User), status: repairStoredStatus((row as User).status) } as User)
        : null,
    )
    .filter((u): u is User => Boolean(u && typeof u.id === 'string' && typeof u.email === 'string'));
}

export function buildProvisionedUser(
  userData: Omit<User, 'id' | 'totalPoints' | 'approvedTasksCount' | 'joinedDate' | 'lastActive' | 'status'>,
): User {
  return {
    ...userData,
    id: `usr_${Date.now()}`,
    // Provisioned means a profile exists for someone who has not signed up yet; entry stays self-service.
    status: 'pending_approval',
    totalPoints: 0,
    approvedTasksCount: 0,
    joinedDate: new Date().toISOString().split('T')[0],
    lastActive: 'Never signed in',
  };
}

export function extractProtectedFieldAttempts(
  target: User,
  updates: Partial<User>,
): { attempted: string[]; attemptedRole?: { previousRole: Role; newRole: Role } } {
  const { role, status, totalPoints, approvedTasksCount } = updates;
  const attempted: string[] = [];
  if (role !== undefined && role !== target.role) attempted.push(`role ${target.role} → ${role}`);
  if (status !== undefined && status !== target.status) attempted.push(`status ${target.status} → ${status}`);
  if (totalPoints !== undefined && totalPoints !== target.totalPoints) attempted.push(`score total → ${totalPoints}`);
  if (approvedTasksCount !== undefined && approvedTasksCount !== target.approvedTasksCount) {
    attempted.push(`approved count → ${approvedTasksCount}`);
  }
  const attemptedRole =
    role !== undefined && role !== target.role ? { previousRole: target.role, newRole: role } : undefined;
  return { attempted, attemptedRole };
}

export function stripProtectedProfileFields(
  updates: Partial<User>,
): Omit<Partial<User>, 'role' | 'status' | 'totalPoints' | 'approvedTasksCount'> {
  const { role: _role, status: _status, totalPoints: _points, approvedTasksCount: _count, ...safe } = updates;
  void _role;
  void _status;
  void _points;
  void _count;
  return safe;
}

export function formatAccountStatusAction(status: AccountStatus): string {
  return `Account ${status.replace(/_/g, ' ')}`;
}
