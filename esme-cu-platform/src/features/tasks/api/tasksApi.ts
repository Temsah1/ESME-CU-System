import type { QueryClient } from '@tanstack/react-query';
import { QUERY_KEYS } from '../../../data/queryClient';
import type { TasksRepository } from '../../../data/repositories/types';
import type { Task } from '../../../types';

export const TASKS_QUERY_KEY = QUERY_KEYS.tasks;

export function syncTasksQueryCache(queryClient: QueryClient, tasks: Task[]): void {
  queryClient.setQueryData(TASKS_QUERY_KEY, tasks);
}

export function invalidateTasksQuery(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
}

export function fetchTasksList(repo: TasksRepository): Promise<Task[]> {
  return repo.list();
}

export function persistTaskStatusChange(
  repo: TasksRepository,
  queryClient: QueryClient,
  id: string,
  status: Task['status'],
): void {
  void repo.moveStatus(id, status).catch(() => {
    void invalidateTasksQuery(queryClient);
  });
}

export function persistTaskCreation(
  repo: TasksRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  tempId: string,
  taskData: Omit<Task, 'id' | 'createdAt'>,
  actorId: string,
  onSavedProviderRecord: (saved: Task) => void,
): void {
  void repo
    .create(taskData, actorId)
    .then((saved) => {
      if (providerMode) {
        onSavedProviderRecord(saved);
        void invalidateTasksQuery(queryClient);
      }
    })
    .catch(() => {
      if (providerMode) {
        void invalidateTasksQuery(queryClient);
      }
    });
}

export function persistTaskUpdate(
  repo: TasksRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  id: string,
  next: Task,
  actorId: string,
): void {
  void repo.update(id, next, actorId).catch(() => {
    if (providerMode) {
      void invalidateTasksQuery(queryClient);
    }
  });
}

export function persistTaskArchive(
  repo: TasksRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  id: string,
  actorId: string,
  archivedAt: string,
  actorName: string,
): void {
  void repo.archive(id, actorId, archivedAt, actorName).catch(() => {
    if (providerMode) {
      void invalidateTasksQuery(queryClient);
    }
  });
}

export function persistTaskRestore(
  repo: TasksRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  id: string,
): void {
  void repo.restore(id).catch(() => {
    if (providerMode) {
      void invalidateTasksQuery(queryClient);
    }
  });
}

export function persistTaskRemoval(
  repo: TasksRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  id: string,
): void {
  void repo.remove(id).catch(() => {
    if (providerMode) {
      void invalidateTasksQuery(queryClient);
    }
  });
}
