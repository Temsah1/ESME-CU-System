import type { Committee, Task, User } from '../../../types';
import {
  draftFromTask,
  mayEditTaskFields,
  normalizeTaskDraft,
  validateTaskDraft,
  TASK_CATEGORIES,
  TASK_LIMITS,
  type TaskDraft,
} from '../../../domain/tasks';
import {
  assertTaskMove,
  checkRevisionFeedback,
  selfServiceMoves,
} from '../../../domain/workflow';

export {
  draftFromTask,
  mayEditTaskFields,
  normalizeTaskDraft,
  validateTaskDraft,
  TASK_CATEGORIES,
  TASK_LIMITS,
  assertTaskMove,
  checkRevisionFeedback,
  selfServiceMoves,
  type TaskDraft,
};

export function buildCreatedTaskRecord(
  taskData: Omit<Task, 'id' | 'createdAt'>,
  committees: Committee[],
  users: User[],
): Task {
  const committee = committees.find((c) => c.id === taskData.committeeId);
  return {
    ...taskData,
    committeeName: committee?.name ?? taskData.committeeName,
    assigneeNames: users.filter((u) => taskData.assigneeIds.includes(u.id)).map((u) => u.name),
    id: `task_${Date.now()}`,
    createdAt: new Date().toISOString().split('T')[0],
  };
}

export function buildUpdatedTaskRecord(
  existing: Task,
  updates: Partial<Task>,
  committees: Committee[],
  users: User[],
): Task {
  const draft = normalizeTaskDraft(draftFromTask({ ...existing, ...updates }));
  const committee = committees.find((c) => c.id === draft.committeeId);
  return {
    ...existing,
    ...draft,
    committeeName: committee?.name ?? existing.committeeName,
    assigneeNames: draft.assigneeIds
      .map((assigneeId) => users.find((u) => u.id === assigneeId)?.name ?? '')
      .filter(Boolean),
    status: updates.status ?? existing.status,
    referenceLinks: updates.referenceLinks ?? existing.referenceLinks,
  };
}
