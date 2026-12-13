// @vitest-environment jsdom
import React, { useRef, useState } from 'react';
import { QueryClient } from '@tanstack/react-query';
import { renderHook, act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  extractProtectedFieldAttempts,
  stripProtectedProfileFields,
} from '../domain/memberHelpers';
import { useMembersFeature, type MembersActionCallbacks } from './useMembersFeature';
import { createLocalRepositories } from '../../../data/repositories/local';
import type { Committee, User } from '../../../types';

const TARGET_USER: User = {
  id: 'usr_member',
  name: 'Aya Student',
  email: 'aya@esme-cu.edu',
  username: 'aya.student',
  role: 'member',
  status: 'active',
  committeeId: 'com_eng',
  totalPoints: 25,
  approvedTasksCount: 2,
  joinedDate: '2026-01-10',
  lastActive: 'Now',
};

const ADMIN_USER: User = {
  ...TARGET_USER,
  id: 'usr_admin',
  name: 'Kareem Admin',
  email: 'kareem@esme-cu.edu',
  username: 'kareem',
  role: 'super_admin',
};

describe('members feature slice', () => {
  it('detects and strips protected fields during profile edits', () => {
    const { attempted, attemptedRole } = extractProtectedFieldAttempts(TARGET_USER, {
      phone: '01000000000',
      role: 'super_admin',
      totalPoints: 999,
    });

    expect(attempted).toEqual(['role member → super_admin', 'score total → 999']);
    expect(attemptedRole).toEqual({ previousRole: 'member', newRole: 'super_admin' });

    const safe = stripProtectedProfileFields({
      phone: '01000000000',
      role: 'super_admin',
      status: 'suspended',
      totalPoints: 999,
      approvedTasksCount: 100,
    });
    expect(safe).toEqual({ phone: '01000000000' });
  });

  it('logs refusals on protected edits and updates profile fields via useMembersFeature', () => {
    const queryClient = new QueryClient();
    const repositories = createLocalRepositories(null);
    const logAction = vi.fn();
    const logRefusal = vi.fn();

    const { result } = renderHook(() => {
      const [, setCommittees] = useState<Committee[]>([]);
      const callbacksRef = useRef<MembersActionCallbacks | null>({
        currentUser: ADMIN_USER,
        guard: () => {},
        logAction,
        logRefusal,
        committeeActor: () => ({ role: 'super_admin', id: ADMIN_USER.id }),
      });

      return useMembersFeature({
        adapter: null,
        identity: null,
        repositories,
        queryClient,
        committees: [],
        setCommittees,
        readInitial: () => [TARGET_USER],
        persistLocal: () => {},
        callbacksRef,
      });
    });

    act(() => {
      result.current.updateUser(TARGET_USER.id, {
        department: 'Metallurgical',
        role: 'super_admin',
      });
    });

    expect(result.current.users[0].department).toBe('Metallurgical');
    expect(result.current.users[0].role).toBe('member');
    expect(logRefusal).toHaveBeenCalledWith(
      'Protected Field Write Refused',
      TARGET_USER.id,
      'A profile edit cannot set role member → super_admin.',
      { previousRole: 'member', newRole: 'super_admin' },
    );
    expect(logAction).toHaveBeenCalledWith(
      'Updated User Profile',
      'user',
      TARGET_USER.id,
      expect.stringContaining('department'),
    );
  });
});
