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

export interface NotificationPayload {
  today: string;
  pastDue: DeliveryNotificationItem[];
  dueToday: DeliveryNotificationItem[];
  tomorrow: DeliveryNotificationItem[];
  thisWeek: DeliveryNotificationItem[];
  pendingApprovals: PendingApprovalNotificationItem[];
  counts: NotificationCounts;
}
