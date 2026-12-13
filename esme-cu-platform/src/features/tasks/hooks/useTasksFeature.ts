import { useEffect, useState } from 'react';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { CapabilityError, scopeFor, type Capability } from '../../../domain/roles';
import type { RepositoryBundle } from '../../../data/repositories/types';
import type {
  AuditLogItem,
  Committee,
  ScoreLedgerEntry,
  Task,
  TaskSubmission,
  User,
} from '../../../types';
import {
  TASKS_QUERY_KEY,
  fetchTasksList,
  persistTaskArchive,
  persistTaskCreation,
  persistTaskRemoval,
  persistTaskRestore,
  persistTaskStatusChange,
  persistTaskUpdate,
  syncTasksQueryCache,
} from '../api/tasksApi';
import {
  assertTaskMove,
  buildCreatedTaskRecord,
  buildUpdatedTaskRecord,
  checkRevisionFeedback,
  draftFromTask,
  mayEditTaskFields,
  selfServiceMoves,
  validateTaskDraft,
} from '../domain/taskHelpers';

export interface UseTasksFeatureOptions {
  repositories: RepositoryBundle;
  queryClient: QueryClient;
  providerActive: boolean;
  currentUser: User | null;
  committees: Committee[];
  users: User[];
  submissions: TaskSubmission[];
  scoreLedger: ScoreLedgerEntry[];
  readInitial: () => Task[];
  persistLocal: (tasks: Task[]) => void;
  guard: (capability: Capability, target?: { id?: string; committeeId?: string }) => void;
  logAction: (
    action: string,
    targetType: AuditLogItem['targetType'],
    targetId: string,
    details: string,
    evidence?: Pick<AuditLogItem, 'outcome' | 'previousRole' | 'newRole' | 'reason'>,
  ) => void;
  announceTaskAssignment: (task: Task, memberIds: string[]) => void;
  stamp: () => string;
}

export function useTasksFeature({
  repositories,
  queryClient,
  providerActive,
  currentUser,
  committees,
  users,
  submissions,
  scoreLedger,
  readInitial,
  persistLocal,
  guard,
  logAction,
  announceTaskAssignment,
  stamp,
}: UseTasksFeatureOptions) {
  const [tasks, setTasks] = useState<Task[]>(readInitial);

  useEffect(() => {
    if (repositories.mode === 'local') {
      persistLocal(tasks);
    }
  }, [tasks, repositories.mode, persistLocal]);

  const tasksQuery = useQuery({
    queryKey: TASKS_QUERY_KEY,
    queryFn: () => fetchTasksList(repositories.tasks),
    enabled: providerActive,
  });

  useEffect(() => {
    if (providerActive && tasksQuery.data) {
      setTasks(tasksQuery.data);
    }
  }, [providerActive, tasksQuery.data]);

  /**
   * A member's tasks.write is scoped to rows they are on, so the target must name the
   * member; passing only a committee would let any member edit anyone's task.
   */
  const guardTaskWrite = (task: Task) => {
    if (!currentUser) throw new CapabilityError('tasks.write');
    if (scopeFor(currentUser.role, 'tasks.write') === 'self' && !task.assigneeIds.includes(currentUser.id)) {
      throw new CapabilityError('tasks.write');
    }
    guard('tasks.write', { id: currentUser.id, committeeId: task.committeeId });
  };

  const guardTaskManage = (task: Task, capability: Capability) => {
    if (!currentUser) throw new CapabilityError(capability);
    if (!mayEditTaskFields(currentUser.role) && capability === 'tasks.write') {
      throw new CapabilityError(capability);
    }
    guard(capability, { committeeId: task.committeeId });
  };

  const moveTask = (id: string, to: Task['status']) => {
    const task = tasks.find((t) => t.id === id);
    if (!task) throw new Error('That task is not in this workspace.');
    guardTaskWrite(task);
    const allowed = selfServiceMoves(task.status);
    if (!allowed.includes(to)) {
      throw new Error(
        allowed.length
          ? `From ${task.status.replace(/_/g, ' ')} you may only move this task to ${allowed.join(' or ')}.`
          : `${task.title} is closed — its status is not changed from the board.`,
      );
    }
    assertTaskMove(task.status, to);
    setTasks((prev) => {
      const nextList = prev.map((t) => (t.id === id ? { ...t, status: to } : t));
      syncTasksQueryCache(queryClient, nextList);
      return nextList;
    });
    persistTaskStatusChange(repositories.tasks, queryClient, id, to);
    logAction(
      'Moved Task',
      'task',
      id,
      `${currentUser?.name ?? 'An assignee'}: ${task.title} moved ${task.status.replace(/_/g, ' ')} to ${to.replace(/_/g, ' ')}`,
    );
  };

  /**
   * Claiming, returning or rejecting work from the board. Approval is deliberately absent:
   * it is recorded only in the review center, where the rubric and the independent-reviewer
   * check run, so a board shortcut cannot mint an approval with no quality basis.
   */
  const reviewTask = (
    id: string,
    to: 'under_review' | 'revision_requested' | 'rejected',
    feedback?: string,
  ) => {
    const task = tasks.find((t) => t.id === id);
    if (!task) throw new Error('That task is not in this workspace.');
    if (!currentUser) throw new CapabilityError('submissions.review');
    if (task.status !== 'submitted' && task.status !== 'under_review') {
      throw new Error(`Only work that has been filed is reviewed; ${task.title} is ${task.status.replace(/_/g, ' ')}.`);
    }
    guard('submissions.review', { committeeId: task.committeeId });
    if (to === 'revision_requested') {
      const note = checkRevisionFeedback(feedback);
      if (!note.allowed) throw new Error(note.reason);
    }
    assertTaskMove(task.status, to);
    setTasks((prev) => {
      const nextList = prev.map((t) => (t.id === id ? { ...t, status: to } : t));
      syncTasksQueryCache(queryClient, nextList);
      return nextList;
    });
    persistTaskStatusChange(repositories.tasks, queryClient, id, to);
    logAction(
      'Reviewed Task',
      'task',
      id,
      `${currentUser.name}: ${task.title} ${to.replace(/_/g, ' ')}${feedback?.trim() ? ` — ${feedback.trim()}` : ''}`,
    );
  };

  const addTask = (taskData: Omit<Task, 'id' | 'createdAt'>) => {
    if (!currentUser) throw new CapabilityError('tasks.write');
    if (!mayEditTaskFields(currentUser.role)) throw new CapabilityError('tasks.write');
    guard('tasks.write', { committeeId: taskData.committeeId });

    const issues = validateTaskDraft(draftFromTask({ ...taskData, id: '', createdAt: '' }), committees, users);
    if (issues.length > 0) throw new Error(issues[0].message);

    const newTask = buildCreatedTaskRecord(taskData, committees, users);
    setTasks((prev) => {
      const nextList = [newTask, ...prev];
      syncTasksQueryCache(queryClient, nextList);
      return nextList;
    });
    persistTaskCreation(
      repositories.tasks,
      queryClient,
      repositories.mode === 'provider',
      newTask.id,
      taskData,
      currentUser.id,
      (saved) => setTasks((prev) => prev.map((t) => (t.id === newTask.id ? saved : t))),
    );
    logAction('Created Task', 'task', newTask.id, `Created task: ${newTask.title}`);
    announceTaskAssignment(newTask, newTask.assigneeIds);
  };

  const updateTask = (id: string, updates: Partial<Task>) => {
    const task = tasks.find((t) => t.id === id);
    if (!task) throw new Error('That task is not in this workspace.');
    guardTaskManage(task, 'tasks.write');
    if (task.archivedAt) throw new Error('Archived tasks are read-only. Restore it before editing.');
    if (updates.status && updates.status !== task.status) assertTaskMove(task.status, updates.status);

    const next = buildUpdatedTaskRecord(task, updates, committees, users);
    const issues = validateTaskDraft(draftFromTask(next), committees, users);
    if (issues.length > 0) throw new Error(issues[0].message);
    if (next.committeeId !== task.committeeId) guard('tasks.write', { committeeId: next.committeeId });

    setTasks((prev) => {
      const nextList = prev.map((t) => (t.id === id ? next : t));
      syncTasksQueryCache(queryClient, nextList);
      return nextList;
    });
    persistTaskUpdate(
      repositories.tasks,
      queryClient,
      repositories.mode === 'provider',
      id,
      next,
      currentUser?.id ?? '',
    );
    logAction('Updated Task', 'task', id, `${currentUser?.name ?? 'Someone'} edited ${task.title}`);
    const added = next.assigneeIds.filter((memberId) => !task.assigneeIds.includes(memberId));
    if (added.length > 0) announceTaskAssignment(next, added);
  };

  const archiveTask = (id: string) => {
    const task = tasks.find((t) => t.id === id);
    if (!task) throw new Error('That task is not in this workspace.');
    guard('tasks.delete', { committeeId: task.committeeId });
    if (task.archivedAt) throw new Error('That task is already archived.');
    const archivedAt = stamp();
    const archivedBy = currentUser?.name ?? 'system';
    setTasks((prev) => {
      const nextList = prev.map((t) => (t.id === id ? { ...t, archivedAt, archivedBy } : t));
      syncTasksQueryCache(queryClient, nextList);
      return nextList;
    });
    persistTaskArchive(
      repositories.tasks,
      queryClient,
      repositories.mode === 'provider',
      id,
      currentUser?.id ?? '',
      archivedAt,
      archivedBy,
    );
    logAction(
      'Archived Task',
      'task',
      id,
      `${task.title} archived; assignments, submissions and score history are retained`,
    );
  };

  const restoreTask = (id: string) => {
    const task = tasks.find((t) => t.id === id);
    if (!task) throw new Error('That task is not in this workspace.');
    guard('tasks.delete', { committeeId: task.committeeId });
    if (!task.archivedAt) throw new Error('That task is not archived.');
    setTasks((prev) => {
      const nextList = prev.map((t) => (t.id === id ? { ...t, archivedAt: undefined, archivedBy: undefined } : t));
      syncTasksQueryCache(queryClient, nextList);
      return nextList;
    });
    persistTaskRestore(repositories.tasks, queryClient, repositories.mode === 'provider', id);
    logAction('Restored Task', 'task', id, `${task.title} restored to the board`);
  };

  const deleteTask = (id: string) => {
    const task = tasks.find((t) => t.id === id);
    if (!task) throw new Error('That task is not in this workspace.');
    guard('tasks.delete', { committeeId: task.committeeId });
    const hasSubmissions = submissions.some((s) => s.taskId === id);
    const hasScoreHistory = scoreLedger.some((entry) => entry.taskId === id);
    if (hasSubmissions || hasScoreHistory) {
      throw new Error('This task has submissions or score history; archive it instead of deleting it.');
    }
    setTasks((prev) => {
      const nextList = prev.filter((t) => t.id !== id);
      syncTasksQueryCache(queryClient, nextList);
      return nextList;
    });
    persistTaskRemoval(repositories.tasks, queryClient, repositories.mode === 'provider', id);
    logAction('Deleted Task', 'task', id, `Removed task ${task.title} with no dependent records`);
  };

  return {
    tasks,
    setTasks,
    tasksQuery,
    addTask,
    updateTask,
    archiveTask,
    restoreTask,
    moveTask,
    reviewTask,
    deleteTask,
  };
}
