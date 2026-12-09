// In-app notifications; also delivered live (socket.io) and as push (FCM).

export type NotificationType =
  | 'SYSTEM'
  | 'CERTIFICATE_ELIGIBLE'
  | 'CERTIFICATE_ISSUED'
  | 'SUBMISSION_REVIEWED'
  | 'SUBMISSION_FAILED'
  | 'PAYMENT_SUCCEEDED'
  | 'PAYMENT_REFUNDED'
  | 'PAYMENT_DUE_SOON'
  | 'PAYMENT_OVERDUE';

export const NOTIFICATION_TYPES: readonly NotificationType[] = [
  'SYSTEM',
  'CERTIFICATE_ELIGIBLE',
  'CERTIFICATE_ISSUED',
  'SUBMISSION_REVIEWED',
  'SUBMISSION_FAILED',
  'PAYMENT_SUCCEEDED',
  'PAYMENT_REFUNDED',
  'PAYMENT_DUE_SOON',
  'PAYMENT_OVERDUE',
];

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  /** Ids the client needs to open the related screen, e.g. { course_id }. */
  data: Record<string, string>;
  read_at: string | null;
  created_at: string;
}

export interface UnreadCount {
  unread: number;
}

export type PushPlatform = 'WEB' | 'ANDROID' | 'IOS';
export const PUSH_PLATFORMS: readonly PushPlatform[] = ['WEB', 'ANDROID', 'IOS'];

/** socket.io (namespace /learning), server -> client. */
export const NOTIFICATION_WS_EVENTS = {
  /** AppNotification, right after it is created. */
  NEW: 'notification:new',
} as const;
