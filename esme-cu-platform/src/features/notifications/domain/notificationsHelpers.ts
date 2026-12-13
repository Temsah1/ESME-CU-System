import {
  DEFAULT_ACTION_PREFS,
  buildActionQueue,
  planNotifications,
  sortQueue,
  visibleTo,
  type ActionItem,
  type ActionPrefs,
  type EmittedKey,
} from '../../../domain/actions';
import type { NotificationItem } from '../../../types';

export {
  DEFAULT_ACTION_PREFS,
  buildActionQueue,
  planNotifications,
  sortQueue,
  visibleTo,
  type ActionItem,
  type ActionPrefs,
  type EmittedKey,
};

export function createNotificationEntry(input: {
  title: string;
  message: string;
  type: NotificationItem['type'];
  link?: string;
  timestamp: string;
  sourceKey?: string;
  index?: number;
}): NotificationItem {
  const suffix =
    input.index !== undefined ? `${input.index}` : Math.random().toString(36).slice(2, 6);
  return {
    id: `not_${Date.now()}_${suffix}`,
    title: input.title,
    message: input.message,
    type: input.type,
    timestamp: input.timestamp,
    read: false,
    link: input.link,
    sourceKey: input.sourceKey,
    delivery: 'in_app',
  };
}
