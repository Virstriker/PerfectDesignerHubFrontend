import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClientModule } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { DailyWorkService } from '../services/daily-work.service';
import { ResponseDto } from '../interfaces/customer';

interface EmployeeProfile {
  id: number;
  employeeName: string;
}

interface MeasurementFieldDef {
  key: string;
  label: string;
}

interface MeasurementGroup {
  title: string;
  items: Array<{ label: string; value: string }>;
}

interface AssignedOrder {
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
  assignmentScope: 'whole' | 'items';
  totalItemsInOrder: number;
  assignedItemCount: number;
  employeenote?: string | null;
  tops: any[];
  bottoms: any[];
  measurements: Record<string, any> | null;
}

interface LedgerEntry {
  id: number;
  employeeId: number;
  workDetail: string;
  workAmount: number;
  workDate: string;
}

interface LedgerSummary {
  totalEarned: number;
  totalWithdrawn: number;
  netBalance: number;
}

const EMP_SESSION_KEY = 'public_employee_portal_session';

const BLOUSE_FIELDS: MeasurementFieldDef[] = [
  { key: 'sholder', label: 'Shoulder' },
  { key: 'acrossfront', label: 'Across Front' },
  { key: 'acrossback', label: 'Across Back' },
  { key: 'neckround', label: 'Neck Round' },
  { key: 'sholderslope', label: 'Shoulder Slope' },
  { key: 'frontneckdeep', label: 'Front Neck Deep' },
  { key: 'backneckdeep', label: 'Back Neck Deep' },
  { key: 'apexpointlength', label: 'Apex Point' },
  { key: 'bustround', label: 'Bust Round' },
  { key: 'blouselength', label: 'Blouse Length' },
  { key: 'blousebacklength', label: 'Back Length' },
  { key: 'chest', label: 'Chest' },
  { key: 'bust', label: 'Bust' },
  { key: 'weist', label: 'Waist' },
  { key: 'armholdleft', label: 'Armhole Left' },
  { key: 'armholdright', label: 'Armhole Right' },
  { key: 'bicepleft', label: 'Bicep Left' },
  { key: 'bicepright', label: 'Bicep Right' },
  { key: 'morileft', label: 'Mori Left' },
  { key: 'moriright', label: 'Mori Right' },
  { key: 'mori', label: 'Mori' },
  { key: 'sleevelength', label: 'Sleeve Length' }
];

const DRESS_FIELDS: MeasurementFieldDef[] = [
  { key: 'dresssholder', label: 'Shoulder' },
  { key: 'dressacrossfront', label: 'Across Front' },
  { key: 'dressacrossback', label: 'Across Back' },
  { key: 'dressneckround', label: 'Neck Round' },
  { key: 'dresssholderslope', label: 'Shoulder Slope' },
  { key: 'dressfrontneckdeep', label: 'Front Neck Deep' },
  { key: 'dressbackneckdeep', label: 'Back Neck Deep' },
  { key: 'dressapexpointlength', label: 'Apex Point' },
  { key: 'dressweistpoint', label: 'Waist Point' },
  { key: 'sidecutlength', label: 'Side Cut Point' },
  { key: 'dresslength', label: 'Total Length' },
  { key: 'dresschest', label: 'Chest' },
  { key: 'dressbust', label: 'Bust' },
  { key: 'dressweist', label: 'Waist' },
  { key: 'dressheap', label: 'Hip' },
  { key: 'dressarmholdleft', label: 'Armhole Left' },
  { key: 'dressarmholdright', label: 'Armhole Right' },
  { key: 'dressbicepleft', label: 'Bicep Left' },
  { key: 'dressbicepright', label: 'Bicep Right' },
  { key: 'dressmorileft', label: 'Mori Left' },
  { key: 'dressmoriright', label: 'Mori Right' },
  { key: 'dressmori', label: 'Mori' },
  { key: 'dresssleevelength', label: 'Sleeve Length' }
];

const PANT_FIELDS: MeasurementFieldDef[] = [
  { key: 'pantweist', label: 'Pant Waist' },
  { key: 'pantheap', label: 'Pant Hip' },
  { key: 'pantcroch', label: 'Pant Crotch' },
  { key: 'pantjang', label: 'Pant Thigh (Jang)' },
  { key: 'pantknee', label: 'Pant Knee' },
  { key: 'pantankel', label: 'Pant Ankle' },
  { key: 'pantmori', label: 'Pant Mori' },
  { key: 'pantlength', label: 'Pant Length' }
];

const CHANIYA_FIELDS: MeasurementFieldDef[] = [
  { key: 'chaniyawrist', label: 'Chaniya Waist' },
  { key: 'chaniyalength', label: 'Chaniya Length' },
  { key: 'chaniyaheap', label: 'Chaniya Hip' }
];

@Component({
  selector: 'app-employee-portal',
  standalone: true,
  imports: [CommonModule, FormsModule, HttpClientModule],
  providers: [DailyWorkService],
  templateUrl: './employee-portal.component.html',
  styleUrl: './employee-portal.component.css'
})
export class EmployeePortalComponent implements OnInit {
  employee: EmployeeProfile | null = null;
  employeeIdInput: string | number = '';
  verifying = false;
  loginError = '';

  activeTab: 'orders' | 'ledger' = 'orders';

  // Assigned Orders state
  orderStatusFilter: '1' | '4' | 'all' = '1';
  orders: AssignedOrder[] = [];
  ordersLoading = false;
  ordersError = '';
  completingOrderId: number | null = null;
  expandedMeasurements = new Set<number>();

  // Ledger state
  selectedYear = new Date().getFullYear();
  selectedMonth = new Date().getMonth() + 1;
  availableYears: number[] = [];
  readonly months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  ledgerLoading = false;
  ledgerError = '';
  ledgerEntries: LedgerEntry[] = [];
  monthSummary: LedgerSummary = { totalEarned: 0, totalWithdrawn: 0, netBalance: 0 };
  allTimeSummary: LedgerSummary = { totalEarned: 0, totalWithdrawn: 0, netBalance: 0 };

  // Image preview lightbox
  previewImageUrl = '';

  constructor(
    private dailyWorkService: DailyWorkService,
    private route: ActivatedRoute,
    private router: Router
  ) {
    const currentYear = new Date().getFullYear();
    for (let y = currentYear; y >= currentYear - 3; y--) {
      this.availableYears.push(y);
    }
  }

  ngOnInit(): void {
    const paramId = this.route.snapshot.paramMap.get('id');
    const queryId = this.route.snapshot.queryParamMap.get('id');
    const directId = paramId || queryId;

    if (directId) {
      this.employeeIdInput = directId;
      this.loginWithId(Number(directId), false);
      return;
    }

    const saved = localStorage.getItem(EMP_SESSION_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed?.id) {
          this.employee = {
            id: Number(parsed.id),
            employeeName: parsed.employeeName || `Employee #${parsed.id}`
          };
          this.loadOrders();
          this.loadLedger();
        }
      } catch {
        localStorage.removeItem(EMP_SESSION_KEY);
      }
    }
  }

  submitLogin(): void {
    const id = Number(String(this.employeeIdInput ?? '').trim());
    if (!Number.isInteger(id) || id <= 0) {
      this.loginError = 'Please enter a valid Employee ID.';
      return;
    }
    this.loginWithId(id, true);
  }

  private loginWithId(id: number, updateUrl: boolean): void {
    this.verifying = true;
    this.loginError = '';

    this.dailyWorkService.getPublicEmployee(id).subscribe({
      next: (res: ResponseDto) => {
        this.verifying = false;
        if (res?.isSuccess && res.responseObject) {
          this.employee = {
            id: Number(res.responseObject.id),
            employeeName: res.responseObject.employeeName || `Employee #${id}`
          };
          localStorage.setItem(EMP_SESSION_KEY, JSON.stringify(this.employee));
          if (updateUrl) {
            this.router.navigate(['/employee', this.employee.id], { replaceUrl: true });
          }
          this.loadOrders();
          this.loadLedger();
        } else {
          this.loginError = res?.message || 'Employee ID not found.';
        }
      },
      error: (err) => {
        this.verifying = false;
        this.loginError = err?.error?.message || 'Employee ID not found. Please check with the shop.';
      }
    });
  }

  logout(): void {
    localStorage.removeItem(EMP_SESSION_KEY);
    this.employee = null;
    this.employeeIdInput = '';
    this.orders = [];
    this.ledgerEntries = [];
    this.expandedMeasurements.clear();
    this.loginError = '';
    this.router.navigate(['/employee'], { replaceUrl: true });
  }

  switchTab(tab: 'orders' | 'ledger'): void {
    this.activeTab = tab;
    if (tab === 'orders') {
      this.loadOrders();
    } else {
      this.loadLedger();
    }
  }

  setOrderFilter(filter: '1' | '4' | 'all'): void {
    this.orderStatusFilter = filter;
    this.loadOrders();
  }

  markOrderComplete(ord: AssignedOrder): void {
    if (!this.employee || ord.orderstatus !== 1 || this.completingOrderId !== null) return;
    if (!confirm(`Mark Order #${ord.id} (${ord.customer}) as Completed By Employee?`)) return;

    this.completingOrderId = ord.id;
    this.ordersError = '';
    this.dailyWorkService.completePublicEmployeeOrder(this.employee.id, ord.id).subscribe({
      next: (res: ResponseDto) => {
        this.completingOrderId = null;
        if (res?.isSuccess) {
          this.loadOrders();
        } else {
          this.ordersError = res?.message || 'Could not mark order as complete.';
        }
      },
      error: (err) => {
        this.completingOrderId = null;
        this.ordersError = err?.error?.message || 'Could not mark order as complete. Please try again.';
      }
    });
  }

  loadOrders(): void {
    if (!this.employee) return;
    this.ordersLoading = true;
    this.ordersError = '';

    this.dailyWorkService.getPublicEmployeeOrders(this.employee.id, this.orderStatusFilter).subscribe({
      next: (res: ResponseDto) => {
        this.ordersLoading = false;
        if (res?.isSuccess) {
          this.orders = Array.isArray(res.responseObject) ? res.responseObject : [];
        } else {
          this.ordersError = res?.message || 'Could not load assigned orders.';
        }
      },
      error: (err) => {
        this.ordersLoading = false;
        this.ordersError = err?.error?.message || 'Could not load assigned orders right now.';
      }
    });
  }

  loadLedger(): void {
    if (!this.employee) return;
    this.ledgerLoading = true;
    this.ledgerError = '';

    this.dailyWorkService.getPublicEmployeeLedger(this.employee.id, this.selectedYear, this.selectedMonth).subscribe({
      next: (res: ResponseDto) => {
        this.ledgerLoading = false;
        if (res?.isSuccess && res.responseObject) {
          this.ledgerEntries = res.responseObject.entries || [];
          this.monthSummary = res.responseObject.monthSummary || { totalEarned: 0, totalWithdrawn: 0, netBalance: 0 };
          this.allTimeSummary = res.responseObject.allTimeSummary || { totalEarned: 0, totalWithdrawn: 0, netBalance: 0 };
        } else {
          this.ledgerError = res?.message || 'Could not load ledger.';
        }
      },
      error: (err) => {
        this.ledgerLoading = false;
        this.ledgerError = err?.error?.message || 'Could not load amount ledger right now.';
      }
    });
  }

  toggleMeasurements(orderId: number): void {
    if (this.expandedMeasurements.has(orderId)) {
      this.expandedMeasurements.delete(orderId);
    } else {
      this.expandedMeasurements.add(orderId);
    }
  }

  isMeasurementsExpanded(orderId: number): boolean {
    return this.expandedMeasurements.has(orderId);
  }

  getMeasurementGroups(measurements: Record<string, any> | null): MeasurementGroup[] {
    if (!measurements) return [];
    const buildGroup = (title: string, defs: MeasurementFieldDef[]): MeasurementGroup | null => {
      const items = defs
        .map(d => {
          const val = measurements[d.key];
          if (val === null || val === undefined || String(val).trim() === '' || String(val).trim() === '0') {
            return null;
          }
          return { label: d.label, value: String(val).trim() };
        })
        .filter((x): x is { label: string; value: string } => x !== null);
      return items.length > 0 ? { title, items } : null;
    };

    return [
      buildGroup('Blouse Measurements', BLOUSE_FIELDS),
      buildGroup('Dress Measurements', DRESS_FIELDS),
      buildGroup('Pant Measurements', PANT_FIELDS),
      buildGroup('Chaniya Measurements', CHANIYA_FIELDS)
    ].filter((g): g is MeasurementGroup => g !== null);
  }

  isOverdue(order: AssignedOrder): boolean {
    if (!order.deliverydate || order.orderstatus === 3) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const del = new Date(order.deliverydate);
    del.setHours(0, 0, 0, 0);
    return del < today;
  }

  getStatusLabel(status: number): string {
    if (status === 1) return 'Active';
    if (status === 2) return 'Completed';
    if (status === 3) return 'Delivered';
    if (status === 4) return 'Completed By Employee';
    return 'Unknown';
  }

  getStatusClass(status: number): string {
    if (status === 1) return 'pill-active';
    if (status === 2) return 'pill-complete';
    if (status === 3) return 'pill-delivered';
    if (status === 4) return 'pill-emp-complete';
    return '';
  }

  openImagePreview(url: string): void {
    this.previewImageUrl = url;
  }

  closeImagePreview(): void {
    this.previewImageUrl = '';
  }
}
