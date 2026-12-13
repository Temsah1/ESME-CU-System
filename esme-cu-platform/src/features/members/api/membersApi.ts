import type { QueryClient } from '@tanstack/react-query';
import { QUERY_KEYS } from '../../../data/queryClient';
import type { MembersRepository } from '../../../data/repositories/types';
import type { AccountStatus } from '../../../domain/accountState';
import type { Role } from '../../../domain/roles';
import type { User } from '../../../types';

export const MEMBERS_QUERY_KEY = QUERY_KEYS.members;

export function syncMembersQueryCache(queryClient: QueryClient, users: User[]): void {
  queryClient.setQueryData(MEMBERS_QUERY_KEY, users);
}

export function invalidateMembersQuery(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: MEMBERS_QUERY_KEY });
}

export function fetchMembersDirectory(repo: MembersRepository): Promise<User[]> {
  return repo.list();
}

export function persistMemberProfileUpdate(
  repo: MembersRepository,
  queryClient: QueryClient,
  id: string,
  safeUpdates: Partial<User>,
  options: { committeeChanged: boolean; committeeId: string | null; subTeam: string | null },
): void {
  void repo.updateProfile(id, safeUpdates, options).catch(() => {
    void invalidateMembersQuery(queryClient);
  });
}

export function persistMemberStatus(
  repo: MembersRepository,
  id: string,
  status: AccountStatus,
): Promise<void> {
  return repo.setStatus(id, status);
}

export function persistMemberRole(
  repo: MembersRepository,
  id: string,
  role: Role,
): Promise<void> {
  return repo.assignRole(id, role);
}
