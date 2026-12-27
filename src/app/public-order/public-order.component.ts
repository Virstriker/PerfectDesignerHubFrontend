import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClientModule } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { OrderServiceService } from '../services/order-service.service';
import { addOrderDto } from '../interfaces/order';
import { OrderFormComponent } from '../shared/order-form/order-form.component';

interface PhoneCustomerProfile {
  id: number;
  name: string;
  surname: string;
  fullName: string;
}

interface TrackedOrder {
  id: number;
  customerid: number;
  customer: string;
  branchname: string;
  orderdate: string;
  deliverydate: string;
  trialdate?: string | null;
  samplegiven?: boolean;
  samplecount?: number;
  orderstatus: number;
  totalprice: number;
  tops: any[];
  bottoms: any[];
}

interface PendingTrackedOrder {
  id: number;
  customerid: number;
  customer: string;
  status: string;
  createdat: string;
  tops: any[];
  bottoms: any[];
}

const PHONE_SESSION_KEY = 'public_customer_phone_session';

@Component({
  selector: 'app-public-order',
  standalone: true,
  imports: [CommonModule, FormsModule, HttpClientModule, OrderFormComponent],
  providers: [OrderServiceService],
  templateUrl: './public-order.component.html',
  styleUrl: './public-order.component.css'
})
export class PublicOrderComponent implements OnInit {
  // Entry gate state
  view: 'gate' | 'phone-portal' | 'id-form' | 'id-done' | 'phone-done' = 'gate';
  loginMode: 'phone' | 'id' = 'phone';

  // Phone login state (track + place orders)
  phoneInput = '';
  phoneError = '';
  loggingInPhone = false;
  phoneToken = '';
  phoneDisplay = '';
  phoneCustomers: PhoneCustomerProfile[] = [];
  selectedFilterCustomerId: number | 'all' = 'all';
  orderCustomerId = 0;

  // Phone portal tabs & orders
  activeTab: 'orders' | 'place' = 'orders';
  ordersLoading = false;
  ordersError = '';
  trackedOrders: TrackedOrder[] = [];
  pendingOrders: PendingTrackedOrder[] = [];
  expandedOrderIds = new Set<number>();

  // Customer ID state (place order ONLY - no tracking)
  customerIdInput: string | number = '';
  customerId = 0;
  customerName = '';
  verifying = false;
  idError = '';

  // Shared submit state
  submitting = false;

  // Image preview lightbox
  previewImageUrl = '';

  constructor(
    private orderService: OrderServiceService,
    private route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    const queryId = this.route.snapshot.queryParamMap.get('id');
    if (queryId) {
      this.loginMode = 'id';
      this.customerIdInput = queryId;
      this.view = 'gate';
      return;
    }

    // Restore phone-authenticated session if present
    const saved = localStorage.getItem(PHONE_SESSION_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed?.token && Array.isArray(parsed.customers) && parsed.customers.length > 0) {
          this.phoneToken = parsed.token;
          this.phoneCustomers = parsed.customers;
          this.phoneDisplay = parsed.phoneDisplay || '';
          this.selectedFilterCustomerId = parsed.customers.length > 1 ? 'all' : parsed.customers[0].id;
          this.orderCustomerId = parsed.customers[0].id;
          this.view = 'phone-portal';
          this.activeTab = 'orders';
          this.loadPhoneOrders();
        }
      } catch {
        localStorage.removeItem(PHONE_SESSION_KEY);
      }
    }
  }

  switchLoginMode(mode: 'phone' | 'id'): void {
    this.loginMode = mode;
    this.phoneError = '';
    this.idError = '';
  }

  // ---------- Phone Login (Track & Place Order) ----------

  loginWithPhone(): void {
    const raw = String(this.phoneInput || '').trim();
    if (!raw) {
      this.phoneError = 'Please enter your registered phone number.';
      return;
    }
    this.phoneError = '';
    this.loggingInPhone = true;

    this.orderService.loginPublicCustomerByPhone(raw).subscribe({
      next: (res: any) => {
        this.loggingInPhone = false;
        if (res?.isSuccess && res.responseObject?.token) {
          this.phoneToken = res.responseObject.token;
          this.phoneCustomers = res.responseObject.customers || [];
          this.phoneDisplay = raw;
          this.selectedFilterCustomerId = this.phoneCustomers.length > 1 ? 'all' : (this.phoneCustomers[0]?.id || 'all');
          this.orderCustomerId = this.phoneCustomers[0]?.id || 0;

          localStorage.setItem(PHONE_SESSION_KEY, JSON.stringify({
            token: this.phoneToken,
            customers: this.phoneCustomers,
            phoneDisplay: this.phoneDisplay
          }));

          this.view = 'phone-portal';
          this.activeTab = 'orders';
          this.loadPhoneOrders();
        } else {
          this.phoneError = res?.message || 'Could not find an account with this phone number.';
        }
      },
      error: (err) => {
        this.loggingInPhone = false;
        this.phoneError = err?.error?.message || 'No account found with this phone number.';
      }
    });
  }

  loadPhoneOrders(): void {
    if (!this.phoneToken) return;
    this.ordersLoading = true;
    this.ordersError = '';

    this.orderService.getPublicCustomerOrders(this.phoneToken, this.selectedFilterCustomerId).subscribe({
      next: (res: any) => {
        this.ordersLoading = false;
        if (res?.isSuccess && res.responseObject) {
          this.trackedOrders = res.responseObject.orders || [];
          this.pendingOrders = res.responseObject.pendingOrders || [];
          if (this.trackedOrders.length > 0 && this.expandedOrderIds.size === 0) {
            this.expandedOrderIds.add(this.trackedOrders[0].id);
          }
        } else {
          this.ordersError = res?.message || 'Could not load your orders.';
        }
      },
      error: (err) => {
        this.ordersLoading = false;
        if (err?.status === 401) {
          this.logoutPhone();
          this.phoneError = 'Session expired. Please log in again with your phone number.';
        } else {
          this.ordersError = err?.error?.message || 'Could not load your orders right now.';
        }
      }
    });
  }

  onProfileFilterChange(): void {
    this.loadPhoneOrders();
  }

  toggleOrderExpand(orderId: number): void {
    if (this.expandedOrderIds.has(orderId)) {
      this.expandedOrderIds.delete(orderId);
    } else {
      this.expandedOrderIds.add(orderId);
    }
  }

  isOrderExpanded(orderId: number): boolean {
    return this.expandedOrderIds.has(orderId);
  }

  get selectedOrderCustomerName(): string {
    const found = this.phoneCustomers.find(c => c.id === Number(this.orderCustomerId));
    return found ? (found.name || found.fullName) : '';
  }

  get phoneDisplayGreeting(): string {
    if (this.phoneCustomers.length === 1) {
      return this.phoneCustomers[0].fullName || this.phoneCustomers[0].name;
    }
    return this.phoneDisplay || `${this.phoneCustomers.length} profiles`;
  }

  getProgressStage(status: number): number {
    if (status === 3) return 3;
    if (status === 2 || status === 4) return 2;
    return 1;
  }

  getOrderStatusLabel(status: number): string {
    if (status === 1) return 'In Stitching';
    if (status === 2) return 'Ready for Pickup';
    if (status === 3) return 'Delivered';
    if (status === 4) return 'Stitching Done';
    return 'Processing';
  }

  getOrderStatusClass(status: number): string {
    if (status === 1) return 'status-active';
    if (status === 2) return 'status-ready';
    if (status === 3) return 'status-delivered';
    if (status === 4) return 'status-ready';
    return '';
  }

  onPhoneOrderSubmitted(order: addOrderDto): void {
    const targetCustomerId = Number(this.orderCustomerId) || this.phoneCustomers[0]?.id;
    if (!targetCustomerId) return;

    this.submitting = true;
    this.orderService.submitPublicOrder({
      customerid: targetCustomerId,
      tops: order.tops,
      bottoms: order.bottoms
    }).subscribe({
      next: (res: any) => {
        this.submitting = false;
        if (res?.isSuccess) {
          this.view = 'phone-done';
        } else {
          alert(res?.message || 'Could not submit order');
        }
      },
      error: (err) => {
        this.submitting = false;
        alert(err?.error?.message || 'Could not submit order. Please try again.');
      }
    });
  }

  viewOrdersAfterSubmit(): void {
    this.view = 'phone-portal';
    this.activeTab = 'orders';
    this.loadPhoneOrders();
  }

  placeAnotherFromPhone(): void {
    this.view = 'phone-portal';
    this.activeTab = 'place';
  }

  logoutPhone(): void {
    localStorage.removeItem(PHONE_SESSION_KEY);
    this.phoneToken = '';
    this.phoneCustomers = [];
    this.trackedOrders = [];
    this.pendingOrders = [];
    this.expandedOrderIds.clear();
    this.phoneInput = '';
    this.view = 'gate';
    this.loginMode = 'phone';
  }

  // ---------- Customer ID Mode (Place Order ONLY) ----------

  verifyId(): void {
    const raw = String(this.customerIdInput ?? '').trim();
    const id = Number(raw);
    if (!raw || !Number.isInteger(id) || id <= 0) {
      this.idError = 'Please enter a valid Customer ID';
      return;
    }
    this.idError = '';
    this.verifying = true;
    this.orderService.verifyPublicCustomer(id).subscribe({
      next: (res: any) => {
        this.verifying = false;
        if (res?.isSuccess) {
          this.customerId = Number(res.responseObject.id);
          this.customerName = res.responseObject.name || '';
          this.view = 'id-form';
        } else {
          this.idError = res?.message || 'Customer ID not found';
        }
      },
      error: (err) => {
        this.verifying = false;
        this.idError = err?.error?.message || 'Customer ID not found. Please check with the shop.';
      }
    });
  }

  onIdOrderSubmitted(order: addOrderDto): void {
    this.submitting = true;
    this.orderService.submitPublicOrder({
      customerid: this.customerId,
      tops: order.tops,
      bottoms: order.bottoms
    }).subscribe({
      next: (res: any) => {
        this.submitting = false;
        if (res?.isSuccess) {
          // Clear verified ID immediately so ID mode only allows adding that order
          this.customerId = 0;
          this.customerName = '';
          this.customerIdInput = '';
          this.view = 'id-done';
        } else {
          alert(res?.message || 'Could not submit order');
        }
      },
      error: (err) => {
        this.submitting = false;
        alert(err?.error?.message || 'Could not submit order. Please try again.');
      }
    });
  }

  backToGate(mode: 'phone' | 'id' = 'phone'): void {
    this.customerId = 0;
    this.customerName = '';
    this.idError = '';
    this.phoneError = '';
    this.loginMode = mode;
    this.view = 'gate';
  }

  openImagePreview(url: string): void {
    this.previewImageUrl = url;
  }

  closeImagePreview(): void {
    this.previewImageUrl = '';
  }
}
