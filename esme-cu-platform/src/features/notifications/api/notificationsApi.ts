import type { QueryClient } from '@tanstack/react-query';
import { QUERY_KEYS } from '../../../data/queryClient';
import type { NotificationsRepository } from '../../../data/repositories/types';
import type { NotificationItem } from '../../../types';

export const NOTIFICATIONS_QUERY_KEY = QUERY_KEYS.notifications;

export function invalidateNotifications(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
}

export function fetchNotifications(repo: NotificationsRepository, profileId?: string): Promise<NotificationItem[]> {
  return repo.list(profileId);
}

export function persistNotificationCreate(
  repo: NotificationsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  item: NotificationItem,
  profileId: string,
): void {
  if (!providerMode) return;
  void repo
    .create(item, profileId)
    .then(() => {
      void invalidateNotifications(queryClient);
    })
    .catch(() => {
      // Notification persistence failures should not block primary user workflow.
    });
}

export function persistNotificationMarkRead(
  repo: NotificationsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  id: string,
): void {
  if (!providerMode) return;
  void repo.markRead(id).catch(() => {
    void invalidateNotifications(queryClient);
  });
}

export function persistNotificationsClear(
  repo: NotificationsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  profileId: string,
): void {
  if (!providerMode) return;
  void repo.clearForProfile(profileId).catch(() => {
    void invalidateNotifications(queryClient);
  });
}
