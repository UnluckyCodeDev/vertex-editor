import { useMemo, useSyncExternalStore } from 'react';
import {
  clearNotifications,
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  removeNotification,
  sendNotification,
  subscribeNotifications,
  type SendNotificationInput,
  type VertexNotification,
} from './notificationStore';

export interface UseNotificationsResult {
  notifications: VertexNotification[];
  unreadCount: number;
  sendNotification: (input: SendNotificationInput) => VertexNotification;
  markRead: (id: string) => void;
  markAllRead: () => void;
  clear: () => void;
  remove: (id: string) => void;
}

export function useNotifications(): UseNotificationsResult {
  const notifications = useSyncExternalStore(
    subscribeNotifications,
    getNotifications,
    getNotifications
  );

  const unreadCount = useMemo(
    () => notifications.reduce((acc, item) => acc + (item.read ? 0 : 1), 0),
    [notifications]
  );

  return {
    notifications,
    unreadCount,
    sendNotification,
    markRead: markNotificationRead,
    markAllRead: markAllNotificationsRead,
    clear: clearNotifications,
    remove: removeNotification,
  };
}
