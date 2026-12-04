import { apiClient } from './client';

export type NotificationKind =
  | 'PRESCRIPTION'
  | 'DANGER_ALERT'
  | 'DOCUMENT_READY'
  | 'DOCUMENT_FAILED'
  | 'RECORDS_OPENED'
  | 'QUEUE_TOKEN'
  | 'FOLLOW_UP'
  | 'ACCOUNT_APPROVED'
  | 'ALERT_RANGES'
  | 'LAB_ORDER'
  | 'LAB_RESULT'
  | 'LAB_REVIEWED'
  | 'REPORT_VIEWED'
  | 'DATA_EXPORT';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  /** In-app path to open, e.g. "/patient/medications". */
  link: string;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface NotificationList {
  unread_count: number;
  data: AppNotification[];
}

/** In-app notification centre (design P32). */
export const notificationsApi = {
  list: async (): Promise<NotificationList> => {
    const { data } = await apiClient.get('/notifications/');
    return { unread_count: data.unread_count ?? 0, data: data.data ?? [] };
  },
  markRead: async (id: string) => {
    await apiClient.post(`/notifications/${id}/read/`);
  },
  markAllRead: async () => {
    await apiClient.post('/notifications/read-all/');
  },
};
