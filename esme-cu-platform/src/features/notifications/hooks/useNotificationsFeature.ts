import { useEffect, useState } from 'react';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import type { RepositoryBundle } from '../../../data/repositories/types';
import { CapabilityError, type Capability } from '../../../domain/roles';
import type { AuditLogItem, NotificationItem, SeasonEvent, Task, TaskSubmission, User } from '../../../types';
import {
  NOTIFICATIONS_QUERY_KEY,
  fetchNotifications,
  persistNotificationCreate,
  persistNotificationMarkRead,
  persistNotificationsClear,
} from '../api/notificationsApi';
import {
  buildActionQueue,
  createNotificationEntry,
  planNotifications,
  sortQueue,
  visibleTo,
  type ActionItem,
  type ActionPrefs,
  type EmittedKey,
} from '../domain/notificationsHelpers';

export interface UseNotificationsFeatureOptions {
  repositories: RepositoryBundle;
  queryClient: QueryClient;
  providerActive: boolean;
  currentUser: User | null;
  tasks: Task[];
  submissions: TaskSubmission[];
  seasonEvents: SeasonEvent[];
  users: User[];
  readInitialNotifications: () => NotificationItem[];
  readInitialEmittedKeys: () => EmittedKey[];
  readInitialActionPrefs: () => ActionPrefs;
  persistLocalNotifications: (items: NotificationItem[]) => void;
  persistLocalEmittedKeys: (keys: EmittedKey[]) => void;
  persistLocalActionPrefs: (prefs: ActionPrefs) => void;
  guard: (capability: Capability, target?: { id?: string; committeeId?: string }) => void;
  logAction: (action: string, targetType: AuditLogItem['targetType'], targetId: string, details: string) => void;
  announceOverdueMember: (input: {
    member: User;
    task: Task;
    daysRemaining: number;
    key: string;
  }) => void;
  stamp: () => string;
}

export function useNotificationsFeature({
  repositories,
  queryClient,
  providerActive,
  currentUser,
  tasks,
  submissions,
  seasonEvents,
  users,
  readInitialNotifications,
  readInitialEmittedKeys,
  readInitialActionPrefs,
  persistLocalNotifications,
  persistLocalEmittedKeys,
  persistLocalActionPrefs,
  guard,
  logAction,
  announceOverdueMember,
  stamp,
}: UseNotificationsFeatureOptions) {
  const [notifications, setNotifications] = useState<NotificationItem[]>(readInitialNotifications);
  const [emittedKeys, setEmittedKeys] = useState<EmittedKey[]>(readInitialEmittedKeys);
  const [actionPrefs, setActionPrefsState] = useState<ActionPrefs>(readInitialActionPrefs);

  useEffect(() => {
    if (repositories.mode === 'local') persistLocalNotifications(notifications);
  }, [notifications, repositories.mode, persistLocalNotifications]);
  useEffect(() => persistLocalEmittedKeys(emittedKeys), [emittedKeys, persistLocalEmittedKeys]);
  useEffect(() => persistLocalActionPrefs(actionPrefs), [actionPrefs, persistLocalActionPrefs]);

  const notificationsQuery = useQuery({
    queryKey: NOTIFICATIONS_QUERY_KEY,
    queryFn: () => fetchNotifications(repositories.notifications, currentUser?.id),
    enabled: providerActive && Boolean(currentUser?.id),
  });

  useEffect(() => {
    if (providerActive && notificationsQuery.data) {
      setNotifications(notificationsQuery.data);
    }
  }, [providerActive, notificationsQuery.data]);

  const pushNotification = (input: {
    title: string;
    message: string;
    type: NotificationItem['type'];
    link?: string;
    recipientId?: string;
  }) => {
    const item = createNotificationEntry({
      title: input.title,
      message: input.message,
      type: input.type,
      link: input.link,
      timestamp: stamp(),
    });
    setNotifications((prev) => [item, ...prev].slice(0, 200));
    const targetId = input.recipientId ?? currentUser?.id;
    if (targetId) {
      persistNotificationCreate(
        repositories.notifications,
        queryClient,
        repositories.mode === 'provider',
        item,
        targetId,
      );
    }
    return item;
  };

  const markNotificationRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    persistNotificationMarkRead(repositories.notifications, queryClient, repositories.mode === 'provider', id);
  };

  const clearAllNotifications = () => {
    setNotifications([]);
    if (currentUser?.id) {
      persistNotificationsClear(
        repositories.notifications,
        queryClient,
        repositories.mode === 'provider',
        currentUser.id,
      );
    }
  };

  const setActionPrefs = (prefs: ActionPrefs) => {
    if (!currentUser) throw new CapabilityError('tasks.read');
    setActionPrefsState(prefs);
    logAction(
      'Updated Reminder Preferences',
      'system',
      'action-center',
      `${Object.values(prefs.enabled).filter(Boolean).length} of 5 kinds on, ${prefs.leadDays} day lead`,
    );
  };

  const actionQueue = (): ActionItem[] => {
    if (!currentUser) return [];
    const actor = { role: currentUser.role, id: currentUser.id, committeeId: currentUser.committeeId };
    const queue = buildActionQueue({
      tasks,
      submissions,
      events: seasonEvents,
      users,
      asOf: new Date().toISOString(),
      prefs: actionPrefs,
    });
    return sortQueue(
      queue.filter((item) => visibleTo(actor, { ownerId: item.owner?.id ?? null, committeeId: item.committeeId })),
    );
  };

  const runActionSweep = () => {
    if (!currentUser) throw new CapabilityError('tasks.read');
    guard('tasks.read', { id: currentUser.id, committeeId: currentUser.committeeId });
    const { toEmit, suppressed } = planNotifications(actionQueue(), emittedKeys);
    if (toEmit.length > 0) {
      const at = stamp();
      const batch = toEmit.map((n, index) =>
        createNotificationEntry({
          title: n.title,
          message: n.message,
          type: n.key.startsWith('overdue:') ? 'alert' : 'warning',
          timestamp: at,
          link: n.link,
          sourceKey: n.key,
          index,
        }),
      );
      setNotifications((prev) => [...batch, ...prev].slice(0, 200));
      setEmittedKeys((prev) => [...prev, ...toEmit.map((n) => ({ key: n.key, raisedAt: at }))]);
      for (const item of toEmit) {
        if (!item.key.startsWith('overdue:')) continue;
        const task = tasks.find((t) => t.id === item.key.slice('overdue:'.length));
        if (!task) continue;
        const daysRemaining = Math.ceil((new Date(task.deadline).getTime() - Date.now()) / 86_400_000);
        for (const memberId of task.assigneeIds) {
          const member = users.find((u) => u.id === memberId);
          if (!member) continue;
          announceOverdueMember({ member, task, daysRemaining, key: item.key });
        }
      }
      logAction(
        'Raised Action Reminders',
        'system',
        'action-center',
        `${batch.length} notification(s) written from live records; ${suppressed.length} key(s) already raised`,
      );
    }
    return { emitted: toEmit.length, suppressed };
  };

  return {
    notifications,
    setNotifications,
    emittedKeys,
    setEmittedKeys,
    actionPrefs,
    setActionPrefsState,
    pushNotification,
    markNotificationRead,
    clearAllNotifications,
    setActionPrefs,
    actionQueue,
    runActionSweep,
  };
}
