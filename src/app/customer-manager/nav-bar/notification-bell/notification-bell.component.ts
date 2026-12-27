import { CommonModule } from '@angular/common';
import { Component, ElementRef, HostListener, OnDestroy, OnInit } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';
import {
  DeliveryNotificationItem,
  NotificationCounts,
  NotificationPayload
} from '../../../interfaces/notification';
import { NotificationService } from '../../../services/notification.service';

type NotificationTab = 'all' | 'due' | 'upcoming' | 'approvals';

@Component({
  selector: 'app-notification-bell',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './notification-bell.component.html',
  styleUrl: './notification-bell.component.css'
})
export class NotificationBellComponent implements OnInit, OnDestroy {
  isOpen = false;
  activeTab: NotificationTab = 'all';
  data: NotificationPayload | null = null;
  loading = false;
  error: string | null = null;

  private subscriptions = new Subscription();

  constructor(
    private notificationService: NotificationService,
    private router: Router,
    private elementRef: ElementRef<HTMLElement>
  ) {}

  ngOnInit(): void {
    this.subscriptions.add(
      this.notificationService.data$.subscribe(data => {
        this.data = data;
      })
    );
    this.subscriptions.add(
      this.notificationService.loading$.subscribe(loading => {
        this.loading = loading;
      })
    );
    this.subscriptions.add(
      this.notificationService.error$.subscribe(error => {
        this.error = error;
      })
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  get counts(): NotificationCounts {
    return (
      this.data?.counts ?? {
        pastDue: 0,
        dueToday: 0,
        tomorrow: 0,
        thisWeek: 0,
        pendingApprovals: 0,
        urgent: 0,
        upcoming: 0,
        total: 0
      }
    );
  }

  get urgentBadgeText(): string {
    const count = this.counts.urgent;
    return count > 99 ? '99+' : String(count);
  }

  get dueCount(): number {
    return this.counts.pastDue + this.counts.dueToday;
  }

  get showApprovalsSection(): boolean {
    return (
      (this.activeTab === 'all' || this.activeTab === 'approvals') &&
      (this.data?.pendingApprovals?.length ?? 0) > 0
    );
  }

  get showPastDueSection(): boolean {
    return (
      (this.activeTab === 'all' || this.activeTab === 'due') &&
      (this.data?.pastDue?.length ?? 0) > 0
    );
  }

  get showDueTodaySection(): boolean {
    return (
      (this.activeTab === 'all' || this.activeTab === 'due') &&
      (this.data?.dueToday?.length ?? 0) > 0
    );
  }

  get showTomorrowSection(): boolean {
    return (
      (this.activeTab === 'all' || this.activeTab === 'upcoming') &&
      (this.data?.tomorrow?.length ?? 0) > 0
    );
  }

  get showThisWeekSection(): boolean {
    return (
      (this.activeTab === 'all' || this.activeTab === 'upcoming') &&
      (this.data?.thisWeek?.length ?? 0) > 0
    );
  }

  get hasVisibleItems(): boolean {
    return (
      this.showApprovalsSection ||
      this.showPastDueSection ||
      this.showDueTodaySection ||
      this.showTomorrowSection ||
      this.showThisWeekSection
    );
  }

  get emptyTitle(): string {
    switch (this.activeTab) {
      case 'due':
        return 'No overdue or today deliveries';
      case 'upcoming':
        return 'No upcoming deliveries this week';
      case 'approvals':
        return 'No pending approvals';
      default:
        return "You're all caught up";
    }
  }

  get emptySubtitle(): string {
    switch (this.activeTab) {
      case 'due':
        return 'Deliveries past due or scheduled for today will appear here.';
      case 'upcoming':
        return 'Orders due tomorrow or within the next 7 days will appear here.';
      case 'approvals':
        return 'Customer-submitted orders awaiting review will appear here.';
      default:
        return 'No overdue deliveries, due orders, or pending approvals right now.';
    }
  }

  togglePanel(event: MouseEvent): void {
    event.stopPropagation();
    this.isOpen = !this.isOpen;
    if (this.isOpen) {
      this.notificationService.refresh();
    }
  }

  closePanel(): void {
    this.isOpen = false;
  }

  setTab(tab: NotificationTab): void {
    this.activeTab = tab;
  }

  refreshNow(event?: MouseEvent): void {
    event?.stopPropagation();
    this.notificationService.refresh();
  }

  goToOrder(id: number): void {
    this.closePanel();
    this.router.navigateByUrl(`/customer-manager/order-info/${id}`);
  }

  goToApproval(id: number): void {
    this.closePanel();
    this.router.navigateByUrl(`/customer-manager/approvals/${id}`);
  }

  goToAllOrders(): void {
    this.closePanel();
    this.router.navigateByUrl('/customer-manager/order');
  }

  goToAllApprovals(): void {
    this.closePanel();
    this.router.navigateByUrl('/customer-manager/approvals');
  }

  formatDeliveryDate(order: DeliveryNotificationItem): string {
    if (order.deliverydate_str && /^\d{4}-\d{2}-\d{2}$/.test(order.deliverydate_str)) {
      const [year, month, day] = order.deliverydate_str.split('-');
      return `${day}/${month}/${year}`;
    }
    if (!order.deliverydate) {
      return '';
    }
    const d = new Date(order.deliverydate);
    if (isNaN(d.getTime())) {
      return '';
    }
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}/${month}/${d.getFullYear()}`;
  }

  getOrderStatusLabel(status: number): string {
    if (Number(status) === 2) {
      return 'Complete';
    }
    if (Number(status) === 4) {
      return 'Completed By Employee';
    }
    return 'Active';
  }

  getOrderStatusClass(status: number): string {
    if (Number(status) === 2) return 'status-complete';
    if (Number(status) === 4) return 'status-emp-complete';
    return 'status-active';
  }

  getDaysLabel(daysDiff: number): string {
    const diff = Number(daysDiff);
    if (diff < 0) {
      const overdueDays = Math.abs(diff);
      return overdueDays === 1 ? '1 day overdue' : `${overdueDays} days overdue`;
    }
    if (diff === 0) {
      return 'Today';
    }
    if (diff === 1) {
      return 'Tomorrow';
    }
    return `In ${diff} days`;
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (this.isOpen && !this.elementRef.nativeElement.contains(event.target as Node)) {
      this.isOpen = false;
    }
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.isOpen) {
      this.isOpen = false;
    }
  }
}
