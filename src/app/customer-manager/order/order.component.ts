import { NgFor, CommonModule } from '@angular/common';
import { HttpClientModule } from '@angular/common/http';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { OrderCard, ResponseDto } from '../../interfaces/customer';
import { OrderServiceService } from '../../services/order-service.service';
import { LoaderComponentComponent } from '../../loader-component/loader-component.component';

@Component({
  selector: 'app-order',
  standalone: true,
  imports: [NgFor, CommonModule, FormsModule, RouterModule, HttpClientModule, LoaderComponentComponent],
  providers: [OrderServiceService, LoaderComponentComponent],
  templateUrl: './order.component.html',
  styleUrls: ['./order.component.css']
})
export class OrderComponent implements OnInit {
  orders: OrderCard[] = [];
  filteredOrders: OrderCard[] = [];
  searchTerm: string = '';
  selectedStatus: string = '1';
  selectedDateFilter: string = 'week';
  customStartDate: string = '';
  customEndDate: string = '';
  customDateError: string = '';
  totalPrice: number = 0;
  loading: boolean = true;
  lastFilter: string = 'today';
  pendingCount: number = 0;

  constructor(private orderService: OrderServiceService, private route: Router) { }

  ngOnInit(): void {
    this.loadPendingCount();
    this.applyFilters();
  }

  loadPendingCount() {
    this.orderService.getPendingCount().subscribe({
      next: (response: ResponseDto) => {
        this.pendingCount = response.isSuccess ? Number(response.responseObject) || 0 : 0;
      },
      error: () => { this.pendingCount = 0; }
    });
  }

  goToApprovals() {
    this.route.navigateByUrl("/customer-manager/approvals");
  }

  searchOrder() {
    console.log(this.searchTerm);
    if (!this.searchTerm.trim()) {
      this.applyFilters();
      return;
    }
    this.loading = true;
    this.orderService.searchOrder(this.searchTerm).subscribe({
      next: (response: ResponseDto) => {
        if (response.isSuccess) {
          this.orders = response.responseObject;
          this.filteredOrders = this.orders;
          this.calculateTotalPrice();
        } else {
          alert(response.message);
        }
        this.loading = false;
      },
      error: (error) => {
        console.error(error);
        this.loading = false;
      }
    });
  }

  onSearchInput() {
    if (!this.searchTerm.trim()) {
      this.applyFilters();
    }
  }

  clearSearch() {
    this.searchTerm = '';
    this.applyFilters();
  }

  isOverdue(order: OrderCard): boolean {
    const today = new Date();
    const deliveryDate = new Date(order.deliverydate);
    const status = Number(order.orderstatus);
    return (status === 1 || status === 2 || status === 4) && deliveryDate < today;
  }

  private formatLocalDate(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  private fetchOrdersByDateRange(startDate: Date | string, endDate: Date | string): void {
    this.loading = true;
    this.orderService.getFilterOrders({ startDate, endDate }).subscribe({
      next: (response: ResponseDto) => {
        if (response.isSuccess) {
          this.orders = response.responseObject;
          const list = this.selectedStatus !== 'all'
            ? this.orders.filter(order => order.orderstatus === parseInt(this.selectedStatus))
            : [...this.orders];
          this.filteredOrders = list.sort(
            (a, b) => new Date(b.orderdate).getTime() - new Date(a.orderdate).getTime()
          );
          this.calculateTotalPrice();
          this.loading = false;
        } else {
          alert(response.message);
          this.loading = false;
        }
      },
      error: () => { this.loading = false; }
    });
  }

  applyCustomDateRange(): void {
    this.customDateError = '';
    if (!this.customStartDate || !this.customEndDate) {
      this.customDateError = 'Please select both From and To dates.';
      return;
    }
    if (this.customStartDate > this.customEndDate) {
      this.customDateError = 'From date cannot be after To date.';
      return;
    }
    this.fetchOrdersByDateRange(this.customStartDate, this.customEndDate);
  }

  applyFilters() {
    let filtered = this.orders;
    // Apply date filter
    if (this.selectedDateFilter !== this.lastFilter) {
      this.lastFilter = this.selectedDateFilter;
      if (this.selectedDateFilter !== 'custom') {
        this.customDateError = '';
      }
      const today = new Date();
      switch (this.selectedDateFilter) {
        case 'today':
          this.fetchOrdersByDateRange(new Date(), new Date());
          break;
        case 'week':
          this.fetchOrdersByDateRange(
            new Date(today.setDate(today.getDate() - today.getDay())),
            new Date(today.setDate(today.getDate() - today.getDay() + 6))
          );
          break;
        case 'month':
          this.fetchOrdersByDateRange(
            new Date(today.getFullYear(), today.getMonth(), 1),
            new Date(today.getFullYear(), today.getMonth() + 1, 0)
          );
          break;
        case 'custom':
          this.customDateError = '';
          if (!this.customStartDate || !this.customEndDate) {
            const now = new Date();
            const sevenDaysAgo = new Date(now);
            sevenDaysAgo.setDate(now.getDate() - 7);
            this.customEndDate = this.formatLocalDate(now);
            this.customStartDate = this.formatLocalDate(sevenDaysAgo);
          }
          this.applyCustomDateRange();
          break;
      }
    }

    // Apply status filter
    if (this.selectedStatus !== 'all') {
      filtered = filtered.filter(order =>
        order.orderstatus === parseInt(this.selectedStatus)
      );
    }
    this.filteredOrders = filtered;
    this.calculateTotalPrice();
  }

  calculateTotalPrice() {
    this.totalPrice = this.filteredOrders.reduce((sum, order) => sum + (order.totalprice || 0), 0);
  }

  goToOrder(id: number) {
    this.route.navigateByUrl("/customer-manager/order-info/" + id);
  }

  addOrder() {
    this.route.navigateByUrl("/customer-manager/add-order");
  }

  getStatusText(orderstatus: number): string {
    if (orderstatus == 1) {
      return 'Active';
    } else if (orderstatus == 2) {
      return 'Complete';
    } else if (orderstatus == 4) {
      return 'Completed By Employee';
    } else {
      return 'Delivered';
    }
  }

  getStatusClass(orderstatus: number): string {
    if (orderstatus == 1) {
      return 's-active';
    } else if (orderstatus == 2) {
      return 's-complete';
    } else if (orderstatus == 4) {
      return 's-emp-completed';
    } else {
      return 's-delivered';
    }
  }
}
