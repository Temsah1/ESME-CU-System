// @vitest-environment jsdom
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { buildCreatedTaskRecord, buildUpdatedTaskRecord } from '../domain/taskHelpers';
import { useTasksFeature } from './useTasksFeature';
import { createLocalRepositories } from '../../../data/repositories/local';
import type { Committee, Task, User } from '../../../types';

const COMMITTEE: Committee = {
  id: 'com_eng',
  name: 'Materials Engineering',
  shortCode: 'MAT',
  description: 'Materials R&D',
  objectives: [],
  subTeams: ['Testing'],
  assignments: [],
  isPublic: true,
  status: 'active',
  category: 'technical',
};

const ADMIN_USER: User = {
  id: 'usr_admin',
  name: 'Kareem Admin',
  email: 'kareem@esme-cu.edu',
  username: 'kareem',
  role: 'super_admin',
  status: 'active',
  committeeId: 'com_eng',
  totalPoints: 0,
  approvedTasksCount: 0,
  joinedDate: '2026-01-01',
  lastActive: 'Now',
};

describe('tasks feature slice', () => {
  it('builds created and updated task records purely in domain helpers', () => {
    const created = buildCreatedTaskRecord(
      {
        title: 'Calibrate furnace',
        description: 'Run thermal profile check.',
        committeeId: 'com_eng',
        committeeName: 'Old',
        assigneeIds: ['usr_admin'],
        assigneeNames: [],
        createdById: 'usr_admin',
        createdByName: 'Kareem Admin',
        startDate: '2026-12-01',
        deadline: '2027-02-01',
        acceptanceCriteria: ['Thermal curve verified'],
        priority: 'high',
        points: 20,
        status: 'assigned',
        category: 'Workshop',
      },
      [COMMITTEE],
      [ADMIN_USER],
    );

    expect(created.committeeName).toBe('Materials Engineering');
    expect(created.assigneeNames).toEqual(['Kareem Admin']);

    const updated = buildUpdatedTaskRecord(created, { title: 'Calibrate kiln' }, [COMMITTEE], [ADMIN_USER]);
    expect(updated.title).toBe('Calibrate kiln');
    expect(updated.committeeName).toBe('Materials Engineering');
  });

  it('manages task CRUD and TanStack Query cache inside useTasksFeature', () => {
    const queryClient = new QueryClient();
    const repositories = createLocalRepositories(null);
    const logAction = vi.fn();
    const announceTaskAssignment = vi.fn();
    let latestLocal: Task[] = [];

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(
      () =>
        useTasksFeature({
          repositories,
          queryClient,
          providerActive: false,
          currentUser: ADMIN_USER,
          committees: [COMMITTEE],
          users: [ADMIN_USER],
          submissions: [],
          scoreLedger: [],
          readInitial: () => [],
          persistLocal: (next) => {
            latestLocal = next;
          },
          guard: () => {},
          logAction,
          announceTaskAssignment,
          stamp: () => '2026-12-01 12:00',
        }),
      { wrapper },
    );

    act(() => {
      result.current.addTask({
        title: 'Publish safety checklist',
        description: 'Finalize lab safety requirements.',
        committeeId: 'com_eng',
        committeeName: 'Materials Engineering',
        assigneeIds: ['usr_admin'],
        assigneeNames: ['Kareem Admin'],
        createdById: 'usr_admin',
        createdByName: 'Kareem Admin',
        startDate: '2026-12-01',
        deadline: '2027-03-01',
        acceptanceCriteria: ['Checklist published'],
        priority: 'medium',
        points: 15,
        status: 'assigned',
        category: 'general',
      });
    });

    expect(result.current.tasks).toHaveLength(1);
    expect(latestLocal).toHaveLength(1);
    expect(logAction).toHaveBeenCalledWith(
      'Created Task',
      'task',
      expect.any(String),
      'Created task: Publish safety checklist',
    );
    expect(announceTaskAssignment).toHaveBeenCalledTimes(1);

    const taskId = result.current.tasks[0].id;
    act(() => {
      result.current.moveTask(taskId, 'in_progress');
    });
    expect(result.current.tasks[0].status).toBe('in_progress');

    act(() => {
      result.current.archiveTask(taskId);
    });
    expect(result.current.tasks[0].archivedAt).toBe('2026-12-01 12:00');

    act(() => {
      result.current.restoreTask(taskId);
    });
    expect(result.current.tasks[0].archivedAt).toBeUndefined();

    act(() => {
      result.current.deleteTask(taskId);
    });
    expect(result.current.tasks).toHaveLength(0);
  });
});
