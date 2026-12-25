export interface DeliveryNotificationItem {
  id: number;
  customerid: number;
  customer: string;
  phonenumber?: string | number;
  branchname: string;
  orderdate: string;
  deliverydate: string;
  deliverydate_str: string;
  orderstatus: number;
  totalprice: number;
  days_diff: number;
}

export interface PendingApprovalNotificationItem {
  id: number;
  customerid: number;
  customer: string;
  phonenumber?: string | number;
  status: string;
  itemcount: number;
  createdat: string;
}

export interface NotificationCounts {
  pastDue: number;
  dueToday: number;
  tomorrow: number;
  thisWeek: number;
  pendingApprovals: number;
  urgent: number;
  upcoming: number;
  total: number;
}

export interface LastBackupInfo {
  completed_at: string;
  drive_folder_name?: string;
  drive_file_name?: string;
  table_count?: number;
  row_count?: number;
  size_bytes?: number;
}

export interface NotificationPayload {
  today: string;
  pastDue: DeliveryNotificationItem[];
  dueToday: DeliveryNotificationItem[];
  tomorrow: DeliveryNotificationItem[];
  thisWeek: DeliveryNotificationItem[];
  pendingApprovals: PendingApprovalNotificationItem[];
  counts: NotificationCounts;
  lastBackup?: LastBackupInfo | null;
}
