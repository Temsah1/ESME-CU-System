import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { AuthAdapter, AuthIdentity } from '../../../auth/types';
import type { AccountStatus } from '../../../domain/accountState';
import {
  CommitteeOperationProblem,
  POSITION_LABELS,
  releaseLeadership,
  releasedSeats,
  type CommitteeActor,
} from '../../../domain/committees';
import { validateRosterMove } from '../../../domain/committees';
import { hasCapability, isPrimaryAdmin, validateRoleChange, type Capability, type Role } from '../../../domain/roles';
import { fixtureFor, type TestAccountReport } from '../../../domain/testAccounts';
import type { RepositoryBundle } from '../../../data/repositories/types';
import type { AuditLogItem, Committee, User } from '../../../types';
import {
  fetchMembersDirectory,
  persistMemberProfileUpdate,
  persistMemberRole,
  persistMemberStatus,
  syncMembersQueryCache,
} from '../api/membersApi';
import {
  buildProvisionedUser,
  extractProtectedFieldAttempts,
  formatAccountStatusAction,
  stripProtectedProfileFields,
} from '../domain/memberHelpers';

export interface DirectoryState {
  from: 'provider' | 'local';
  error: string | null;
  accounts: number;
}

export interface MembersActionCallbacks {
  currentUser: User | null;
  guard: (capability: Capability, target?: { id?: string; committeeId?: string }) => void;
  logAction: (
    action: string,
    targetType: AuditLogItem['targetType'],
    targetId: string,
    details: string,
    evidence?: Pick<AuditLogItem, 'outcome' | 'previousRole' | 'newRole' | 'reason'>,
  ) => void;
  logRefusal: (
    action: string,
    targetId: string,
    reason: string,
    roles?: { previousRole: Role; newRole: Role },
  ) => void;
  committeeActor: () => CommitteeActor;
}

export interface UseMembersFeatureOptions {
  adapter: AuthAdapter | null;
  identity: AuthIdentity | null;
  repositories: RepositoryBundle;
  queryClient: QueryClient;
  committees: Committee[];
  setCommittees: React.Dispatch<React.SetStateAction<Committee[]>>;
  readInitial: () => User[];
  persistLocal: (users: User[]) => void;
  callbacksRef: React.RefObject<MembersActionCallbacks | null>;
}

export function useMembersFeature({
  adapter,
  identity,
  repositories,
  queryClient,
  committees,
  setCommittees,
  readInitial,
  persistLocal,
  callbacksRef,
}: UseMembersFeatureOptions) {
  const [users, setUsers] = useState<User[]>(readInitial);
  const [directoryState, setDirectoryState] = useState<DirectoryState>({
    from: 'local',
    error: null,
    accounts: 0,
  });

  const getCallbacks = (): MembersActionCallbacks => {
    if (!callbacksRef.current) {
      throw new Error('Member action callbacks are not initialized.');
    }
    return callbacksRef.current;
  };

  useEffect(() => {
    if (repositories.mode === 'local') {
      persistLocal(users);
    }
  }, [users, repositories.mode, persistLocal]);

  const refreshDirectory = useCallback(async () => {
    if (!adapter || !identity) return;
    if (!hasCapability(identity.role, 'users.read')) {
      setDirectoryState({ from: 'local', error: null, accounts: 0 });
      return;
    }
    try {
      const merged = await fetchMembersDirectory(repositories.members);
      setUsers(merged);
      syncMembersQueryCache(queryClient, merged);
      setDirectoryState({ from: 'provider', error: null, accounts: merged.length });
    } catch (error) {
      setDirectoryState({
        from: 'local',
        error: error instanceof Error ? error.message : 'The account directory could not be loaded.',
        accounts: 0,
      });
    }
  }, [adapter, identity, repositories, queryClient]);

  useEffect(() => {
    void refreshDirectory();
  }, [refreshDirectory]);

  const addUser = async (
    userData: Omit<User, 'id' | 'totalPoints' | 'approvedTasksCount' | 'joinedDate' | 'lastActive' | 'status'>,
  ) => {
    const { guard, logAction } = getCallbacks();
    guard('users.create');
    const email = userData.email.trim().toLowerCase();
    const username = userData.username.trim().toLowerCase();
    if (users.some((u) => u.email.trim().toLowerCase() === email)) {
      throw new Error(
        `An account for ${userData.email} is already in the directory. Assign that account instead of creating a second one.`,
      );
    }
    if (username && users.some((u) => u.username.trim().toLowerCase() === username)) {
      throw new Error(
        `An account already uses the username “${userData.username}”. Assign that account instead of creating a second one.`,
      );
    }
    if (adapter && !adapter.provisionAccount) {
      throw new Error(
        'Provisioning needs an auth identity before the chapter profile can exist, and this build has no way to ' +
          'create one from a browser: esme_profiles.id is a foreign key to auth.users(id), and the Supabase Admin API ' +
          'that would satisfy it only accepts a service-role key, which never ships in frontend code. ' +
          'Use either path: (a) have this person register themselves at /join — the profile is created by the signup ' +
          'trigger and an invitation is not required; or (b) give the deployment a server endpoint that calls ' +
          'admin.createUser() with the service-role key, then wire it as an adapter.provisionAccount().',
      );
    }
    const newUser = buildProvisionedUser(userData);
    if (adapter?.provisionAccount) {
      const result = await adapter.provisionAccount({
        id: newUser.id,
        email: newUser.email,
        username: newUser.username,
        displayName: newUser.name,
        role: newUser.role,
        committeeId: newUser.committeeId,
        subTeam: newUser.subTeam,
        academicYear: newUser.academicYear,
        department: newUser.department,
        phone: newUser.phone,
      });
      if (!result.ok) throw new Error(result.error.message);
    }
    setUsers((prev) => [newUser, ...prev]);
    logAction('Provisioned User', 'user', newUser.id, `Created profile for ${newUser.name} as ${newUser.role}`);
  };

  const updateUser = (id: string, updates: Partial<User>) => {
    const { currentUser, guard, logAction, logRefusal, committeeActor } = getCallbacks();
    const target = users.find((u) => u.id === id);
    const safe = stripProtectedProfileFields(updates);
    if (target) {
      const { attempted, attemptedRole } = extractProtectedFieldAttempts(target, updates);
      if (attempted.length > 0) {
        logRefusal(
          'Protected Field Write Refused',
          id,
          `A profile edit cannot set ${attempted.join(', ')}.`,
          attemptedRole,
        );
      }
    }
    if (id !== currentUser?.id) guard('users.update', { committeeId: target?.committeeId });
    if (safe.committeeId !== undefined && safe.committeeId !== target?.committeeId && currentUser) {
      const verdict = validateRosterMove({
        committees,
        users,
        userId: id,
        toCommitteeId: safe.committeeId || null,
        actor: committeeActor(),
      });
      if (!verdict.allowed) throw new CommitteeOperationProblem(verdict.code, verdict.reason);
    }
    const committeeChanged = safe.committeeId !== undefined && safe.committeeId !== target?.committeeId;
    setUsers((prev) => {
      const nextUsers = prev.map((u) => (u.id === id ? { ...u, ...safe } : u));
      syncMembersQueryCache(queryClient, nextUsers);
      return nextUsers;
    });
    persistMemberProfileUpdate(repositories.members, queryClient, id, safe, {
      committeeChanged,
      committeeId: safe.committeeId ?? null,
      subTeam: safe.subTeam ?? null,
    });
    logAction('Updated User Profile', 'user', id, `Modified fields: ${Object.keys(safe).join(', ') || 'none'}`);
  };

  const setAccountStatus = async (id: string, status: AccountStatus) => {
    const { guard, logAction, logRefusal } = getCallbacks();
    const target = users.find((u) => u.id === id);
    try {
      guard('users.suspend', { committeeId: target?.committeeId });
    } catch (error) {
      logRefusal('Account Status Change Refused', id, error instanceof Error ? error.message : String(error));
      throw error;
    }
    if (!target) return;
    if (target.email === identity?.email && status !== 'active') {
      const reason = 'You cannot lock your own account.';
      logRefusal('Account Status Change Refused', id, reason);
      throw new Error(reason);
    }
    try {
      await persistMemberStatus(repositories.members, id, status);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      logRefusal('Account Status Change Refused', id, msg);
      throw error;
    }
    setUsers((prev) => {
      const nextUsers = prev.map((u) => (u.id === id ? { ...u, status } : u));
      syncMembersQueryCache(queryClient, nextUsers);
      return nextUsers;
    });
    logAction(
      formatAccountStatusAction(status),
      'user',
      id,
      `${target.name}: ${target.status} → ${status}`,
      { outcome: 'allowed', reason: `Status moved from ${target.status} to ${status}` },
    );
  };

  /** Role grants never ride on a profile edit — they are their own privileged operation. */
  const assignRole = async (id: string, role: Role) => {
    const { currentUser, guard, logAction, logRefusal } = getCallbacks();
    const target = users.find((u) => u.id === id);
    if (!target || !currentUser) throw new Error('Member not found.');
    const roles = { previousRole: target.role, newRole: role };
    try {
      guard('users.role.assign', { committeeId: target.committeeId });
    } catch (error) {
      logRefusal('Role Change Refused', id, error instanceof Error ? error.message : String(error), roles);
      throw error;
    }
    const verdict = validateRoleChange(currentUser, target, role, isPrimaryAdmin(target));
    if (!verdict.allowed) {
      logRefusal('Role Change Refused', id, verdict.reason, roles);
      throw new Error(verdict.reason);
    }
    try {
      await persistMemberRole(repositories.members, id, role);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      logRefusal('Role Change Refused', id, msg, roles);
      throw error;
    }
    setUsers((prev) => {
      const nextUsers = prev.map((u) => (u.id === id ? { ...u, role } : u));
      syncMembersQueryCache(queryClient, nextUsers);
      return nextUsers;
    });
    logAction(`Role set to ${role.replace(/_/g, ' ')}`, 'user', id, `${target.name}: ${target.role} → ${role}`, {
      outcome: 'allowed',
      previousRole: target.role,
      newRole: role,
    });
  };

  const deleteUser = (id: string) => {
    const { guard, logAction } = getCallbacks();
    const target = users.find((u) => u.id === id);
    guard('users.delete', { committeeId: target?.committeeId });
    if (!target) return;
    if (target.role === 'super_admin') throw new Error('A Super Admin account cannot be deleted here.');
    const seats = releasedSeats(committees, id);
    setUsers((prev) => prev.filter((u) => u.id !== id));
    if (seats.length > 0) {
      setCommittees((prev) => releaseLeadership(prev, id));
    }
    logAction(
      'Deleted User',
      'user',
      id,
      `Removed user ${target.name}${seats.length > 0 ? ` and vacated ${seats.map((s) => POSITION_LABELS[s.position]).join(', ')} seat(s)` : ''}`,
    );
  };

  const seedTestAccounts = async (): Promise<TestAccountReport> => {
    const { guard, logAction } = getCallbacks();
    guard('users.create');
    if (!adapter) throw new Error('No authentication provider is configured.');
    const report = await adapter.seedTestAccounts({
      committees: committees.map((c) => ({ id: c.id, shortCode: c.shortCode, name: c.name })),
    });
    if (report.refusal) return report;
    await refreshDirectory();
    logAction(
      'Seeded Test Accounts',
      'system',
      'test_accounts',
      `${report.created.length} created, ${report.repaired.length} repaired` +
        (report.conflicts.length > 0 ? `, ${report.conflicts.length} refused as somebody else's identity` : '') +
        (report.unresolvedCommittees.length > 0 ? `, unseated in ${report.unresolvedCommittees.join(', ')}` : '') +
        '. No password is recorded here.',
    );
    return report;
  };

  const removeTestAccounts = async () => {
    const { guard, logAction } = getCallbacks();
    guard('users.delete');
    if (!adapter) throw new Error('No authentication provider is configured.');
    const report = await adapter.removeTestAccounts();
    if (report.refusal) return report;
    const doomed = users.filter((u) => fixtureFor(u) !== undefined);
    if (doomed.length > 0) {
      setUsers((prev) => prev.filter((u) => fixtureFor(u) === undefined));
      for (const tester of doomed) {
        if (releasedSeats(committees, tester.id).length > 0) {
          setCommittees((prev) => releaseLeadership(prev, tester.id));
        }
      }
    }
    logAction(
      'Removed Test Accounts',
      'system',
      'test_accounts',
      `Deleted ${report.removed.length} seeded account(s): ${report.removed.join(', ') || 'none'}`,
    );
    return report;
  };

  return {
    users,
    setUsers,
    directoryState,
    refreshDirectory,
    addUser,
    updateUser,
    setAccountStatus,
    assignRole,
    deleteUser,
    seedTestAccounts,
    removeTestAccounts,
  };
}
