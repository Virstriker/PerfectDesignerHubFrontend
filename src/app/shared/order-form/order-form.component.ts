import { Component, ElementRef, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges, ViewChild } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClientModule } from '@angular/common/http';
import { CustomerServiceService } from '../../services/customer-service.service';
import { DailyWorkService } from '../../services/daily-work.service';
import { addOrderDto, TopItem, BottomItem } from '../../interfaces/order';
import { AddItemDialogComponent } from '../../customer-manager/add-order/add-item-dialog/add-item-dialog.component';

/**
 * Generic order form used by:
 *  - Admin "Add order"            (everything on, direct add)
 *  - Public customer page         (no customer picker / branch / delivery date / price)
 *  - Admin approval detail        (fixed customer, delivery date + prices, approve / reject)
 * Change the layout or items UI here once and it applies to all three.
 */
@Component({
  standalone: true,
  selector: 'app-order-form',
  templateUrl: './order-form.component.html',
  imports: [FormsModule, HttpClientModule, CommonModule, AddItemDialogComponent],
  providers: [CustomerServiceService, DailyWorkService, DatePipe],
  styleUrls: ['./order-form.component.css']
})
export class OrderFormComponent implements OnInit, OnChanges {
  @ViewChild('searchInput') searchInput!: ElementRef;

  // ----- Configuration -----
  @Input() title = 'Add order';
  @Input() showBack = true;
  @Input() showCustomerSelect = true;
  /** Read-only customer name shown when the picker is hidden (e.g. approval page). */
  @Input() fixedCustomerName = '';
  @Input() showBranch = true;
  @Input() showDeliveryDate = true;
  @Input() showPrice = true;
  @Input() showEmployeeAssign = true;
  @Input() allowPhotoUpload = true;
  @Input() showReject = false;
  @Input() submitLabel = 'Submit order';
  @Input() busyLabel = 'Submitting order...';
  @Input() rejectLabel = 'Reject';
  /** Parent sets this while its API call is running. */
  @Input() busy = false;
  /** Used when the picker is hidden and the customer is already known. */
  @Input() customerId: number | null = null;
  /** Pre-fill the form (approval page). */
  @Input() initialOrder: addOrderDto | null = null;

  @Output() submitted = new EventEmitter<addOrderDto>();
  @Output() rejected = new EventEmitter<void>();
  @Output() back = new EventEmitter<void>();

  order: addOrderDto = {
    order: {
      customerid: 0,
      branchname: 'Main',
      orderdate: new Date().toISOString().split('T')[0],
      deliverydate: '',
      trialdate: '',
      samplegiven: false,
      samplecount: 0,
      assignedemployeeid: null,
      employeenote: null,
      totalprice: 0,
      orderstatus: 1
    },
    tops: [],
    bottoms: []
  };

  employees: Array<{ id: number; employeeName: string }> = [];

  minDate: string = new Date().toISOString().split('T')[0];
  showItemDialog = false;
  editingItemType: 'top' | 'bottom' | null = null;
  editingItemData: TopItem | BottomItem | null = null;
  editingItemIndex: number | null = null;
  customerIds: any[] = [];
  customerSearchTerm = '';
  filteredCustomerIds: any[] = [];
  isDropdownOpen = false;

  showAssignNoteDialog = false;
  assignNoteDraft = '';
  pendingAssignment: {
    scope: 'order' | 'top' | 'bottom';
    employeeId: number;
    employeeName: string;
    item?: TopItem | BottomItem;
    itemLabel?: string;
    previousEmployeeId: number | null;
    previousNote: string | null;
    isEditingNoteOnly?: boolean;
  } | null = null;

  constructor(
    private customerService: CustomerServiceService,
    private dailyWorkService: DailyWorkService,
    private datePipe: DatePipe
  ) { }

  ngOnInit() {
    if (this.showCustomerSelect) {
      this.loadCustomers();
    }
    if (this.showEmployeeAssign) {
      this.loadEmployees();
    }
  }

  loadEmployees() {
    this.dailyWorkService.getEmployee().subscribe({
      next: (response: any) => {
        if (response?.isSuccess && Array.isArray(response.responseObject)) {
          this.employees = response.responseObject.map((e: any) => ({
            id: Number(e.id),
            employeeName: e.employeeName || e.employeename || `Employee #${e.id}`
          }));
        }
      },
      error: (err) => console.error('Error loading employees:', err)
    });
  }

  getEmployeeName(id: number | null | undefined): string {
    if (!id) return '';
    const found = this.employees.find(e => e.id === Number(id));
    return found ? found.employeeName : `#${id}`;
  }

  onOrderEmployeeChange(empId: number | null) {
    const prevEmpId = this.order.order.assignedemployeeid ? Number(this.order.order.assignedemployeeid) : null;
    const prevNote = this.order.order.employeenote || null;
    const nextEmpId = empId ? Number(empId) : null;

    if (nextEmpId === null) {
      this.order.order.assignedemployeeid = null;
      this.order.order.employeenote = null;
      return;
    }

    // Update model first so Angular resets the native <select> cleanly if cancelled
    this.order.order.assignedemployeeid = nextEmpId;
    this.pendingAssignment = {
      scope: 'order',
      employeeId: nextEmpId,
      employeeName: this.getEmployeeName(nextEmpId),
      previousEmployeeId: prevEmpId,
      previousNote: prevNote,
      isEditingNoteOnly: false
    };
    this.assignNoteDraft = prevEmpId === nextEmpId ? (prevNote || '') : '';
    this.showAssignNoteDialog = true;
  }

  onItemEmployeeChange(type: 'top' | 'bottom', item: TopItem | BottomItem, empId: number | null) {
    const prevEmpId = item.assignedemployeeid ? Number(item.assignedemployeeid) : null;
    const prevNote = item.employeenote || null;
    const nextEmpId = empId ? Number(empId) : null;

    if (nextEmpId === null) {
      item.assignedemployeeid = null;
      item.employeenote = null;
      return;
    }

    // Update model first so Angular resets the native <select> cleanly if cancelled
    item.assignedemployeeid = nextEmpId;
    this.pendingAssignment = {
      scope: type,
      employeeId: nextEmpId,
      employeeName: this.getEmployeeName(nextEmpId),
      item,
      itemLabel: item.item,
      previousEmployeeId: prevEmpId,
      previousNote: prevNote,
      isEditingNoteOnly: false
    };
    this.assignNoteDraft = prevEmpId === nextEmpId ? (prevNote || '') : '';
    this.showAssignNoteDialog = true;
  }

  openEditAssignNote(scope: 'order' | 'top' | 'bottom', item?: TopItem | BottomItem) {
    if (scope === 'order') {
      const empId = this.order.order.assignedemployeeid ? Number(this.order.order.assignedemployeeid) : null;
      if (!empId) return;
      const currentNote = this.order.order.employeenote || null;
      this.pendingAssignment = {
        scope: 'order',
        employeeId: empId,
        employeeName: this.getEmployeeName(empId),
        previousEmployeeId: empId,
        previousNote: currentNote,
        isEditingNoteOnly: true
      };
      this.assignNoteDraft = currentNote || '';
      this.showAssignNoteDialog = true;
      return;
    }

    if (!item) return;
    const empId = item.assignedemployeeid ? Number(item.assignedemployeeid) : null;
    if (!empId) return;
    const currentNote = item.employeenote || null;
    this.pendingAssignment = {
      scope,
      employeeId: empId,
      employeeName: this.getEmployeeName(empId),
      item,
      itemLabel: item.item,
      previousEmployeeId: empId,
      previousNote: currentNote,
      isEditingNoteOnly: true
    };
    this.assignNoteDraft = currentNote || '';
    this.showAssignNoteDialog = true;
  }

  cancelAssignNoteDialog() {
    if (this.pendingAssignment) {
      const pa = this.pendingAssignment;
      if (pa.scope === 'order') {
        this.order.order.assignedemployeeid = pa.previousEmployeeId;
        this.order.order.employeenote = pa.previousNote;
      } else if (pa.item) {
        pa.item.assignedemployeeid = pa.previousEmployeeId;
        pa.item.employeenote = pa.previousNote;
      }
    }
    this.showAssignNoteDialog = false;
    this.pendingAssignment = null;
    this.assignNoteDraft = '';
  }

  confirmAssignNoteDialog() {
    if (!this.pendingAssignment) return;
    const pa = this.pendingAssignment;
    const cleanNote = this.assignNoteDraft.trim() || null;

    if (pa.scope === 'order') {
      this.order.order.assignedemployeeid = pa.employeeId;
      this.order.order.employeenote = cleanNote;
    } else if (pa.item) {
      pa.item.assignedemployeeid = pa.employeeId;
      pa.item.employeenote = cleanNote;
    }

    this.showAssignNoteDialog = false;
    this.pendingAssignment = null;
    this.assignNoteDraft = '';
  }

  onSampleToggle() {
    if (this.order.order.samplegiven) {
      if (!this.order.order.samplecount || this.order.order.samplecount < 1) {
        this.order.order.samplecount = 1;
      }
    } else {
      this.order.order.samplecount = 0;
    }
  }

  adjustSampleCount(delta: number) {
    const next = Math.min(50, Math.max(1, (Number(this.order.order.samplecount) || 1) + delta));
    this.order.order.samplecount = next;
    this.order.order.samplegiven = true;
  }

  clearTrialDate() {
    this.order.order.trialdate = '';
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['initialOrder'] && this.initialOrder) {
      const copy: addOrderDto = JSON.parse(JSON.stringify(this.initialOrder));
      copy.order.deliverydate = copy.order.deliverydate ? String(copy.order.deliverydate).split('T')[0] : '';
      copy.order.trialdate = copy.order.trialdate ? String(copy.order.trialdate).split('T')[0] : '';
      copy.order.samplegiven = Boolean(copy.order.samplegiven) || Number(copy.order.samplecount) > 0;
      copy.order.samplecount = copy.order.samplegiven ? Math.max(1, Number(copy.order.samplecount) || 1) : 0;
      copy.order.assignedemployeeid = copy.order.assignedemployeeid ? Number(copy.order.assignedemployeeid) : null;
      copy.order.employeenote = copy.order.employeenote || null;
      this.order = copy;
      this.calculateTotalPrice();
    }
  }

  get hasDetailsColumn(): boolean {
    return this.showCustomerSelect || !!this.fixedCustomerName || this.showBranch || this.showDeliveryDate || this.showEmployeeAssign;
  }

  get selectedCustomer(): any {
    return this.customerIds.find(c => c.id === this.order.order.customerid) || null;
  }

  get selectedCustomerName(): string {
    const c = this.selectedCustomer;
    return c ? `${c.name} ${c.surname || ''}`.trim() : '';
  }

  get totalItemCount(): number {
    return (this.order.tops?.length || 0) + (this.order.bottoms?.length || 0);
  }

  loadCustomers() {
    this.customerService.getAllCustomer().subscribe({
      next: (response: any) => {
        if (response.responseObject) {
          this.customerIds = response.responseObject.sort((a: any, b: any) =>
            (a.name + ' ' + (a.surname || '')).localeCompare(b.name + ' ' + (b.surname || ''))
          );
          this.filteredCustomerIds = this.customerIds;
        }
      },
      error: (error) => {
        console.error('Error loading customers:', error);
      }
    });
  }

  openItemPopup() {
    this.showItemDialog = true;
    this.editingItemType = null;
    this.editingItemData = null;
    this.editingItemIndex = null;
  }

  closeItemDialog() {
    this.showItemDialog = false;
    this.editingItemType = null;
    this.editingItemData = null;
    this.editingItemIndex = null;
  }

  editItem(type: 'top' | 'bottom', index: number) {
    this.editingItemType = type;
    this.editingItemIndex = index;
    const item = type === 'top' ? this.order.tops[index] : this.order.bottoms[index];
    this.editingItemData = JSON.parse(JSON.stringify(item));
    this.showItemDialog = true;
  }

  removeItem(type: 'top' | 'bottom', index: number) {
    if (type === 'top') {
      this.order.tops.splice(index, 1);
    } else {
      this.order.bottoms.splice(index, 1);
    }
    this.calculateTotalPrice();
  }

  onItemSaved(event: { type: string; item: TopItem | BottomItem }) {
    if (this.editingItemIndex !== null) {
      if (event.type === 'top') {
        const existing = this.order.tops[this.editingItemIndex];
        this.order.tops[this.editingItemIndex] = {
          ...(existing?.id ? { id: existing.id } : {}),
          ...(existing?.ordertableid ? { ordertableid: existing.ordertableid } : {}),
          ...(existing?.assignedemployeeid !== undefined ? { assignedemployeeid: existing.assignedemployeeid } : {}),
          ...(existing?.assignedemployeename !== undefined ? { assignedemployeename: existing.assignedemployeename } : {}),
          ...(existing?.employeenote !== undefined ? { employeenote: existing.employeenote } : {}),
          ...(event.item as TopItem)
        };
      } else {
        const existing = this.order.bottoms[this.editingItemIndex];
        this.order.bottoms[this.editingItemIndex] = {
          ...(existing?.id ? { id: existing.id } : {}),
          ...(existing?.ordertableid ? { ordertableid: existing.ordertableid } : {}),
          ...(existing?.assignedemployeeid !== undefined ? { assignedemployeeid: existing.assignedemployeeid } : {}),
          ...(existing?.assignedemployeename !== undefined ? { assignedemployeename: existing.assignedemployeename } : {}),
          ...(existing?.employeenote !== undefined ? { employeenote: existing.employeenote } : {}),
          ...(event.item as BottomItem)
        };
      }
    } else {
      if (event.type === 'top') {
        this.order.tops.push(event.item as TopItem);
      } else {
        this.order.bottoms.push(event.item as BottomItem);
      }
    }
    this.calculateTotalPrice();
    this.closeItemDialog();
  }

  calculateTotalPrice() {
    let total = 0;
    this.order.tops.forEach(item => total += (item.price || 0));
    this.order.bottoms.forEach(item => total += (item.price || 0));
    this.order.order.totalprice = total;
  }

  toggleDropdown(event: Event) {
    event.stopPropagation();
    this.isDropdownOpen = !this.isDropdownOpen;
    if (this.isDropdownOpen) {
      this.filterCustomers();
      setTimeout(() => {
        if (this.searchInput?.nativeElement) {
          this.searchInput.nativeElement.focus();
        }
      }, 50);
    }
  }

  filterCustomers() {
    if (!this.customerSearchTerm.trim()) {
      this.filteredCustomerIds = this.customerIds;
    } else {
      const term = this.customerSearchTerm.toLowerCase().trim();
      this.filteredCustomerIds = this.customerIds.filter(customer => {
        const fullName = `${customer.name || ''} ${customer.surname || ''}`.toLowerCase();
        const phone = (customer.phonenumber || '').toString();
        return fullName.includes(term) || phone.includes(term);
      });
    }
  }

  selectCustomer(customer: any) {
    this.order.order.customerid = customer.id;
    this.isDropdownOpen = false;
    this.customerSearchTerm = '';
    this.filterCustomers();
  }

  goBack() {
    this.back.emit();
  }

  onReject() {
    this.rejected.emit();
  }

  onSubmit() {
    if (!this.showCustomerSelect && this.customerId) {
      this.order.order.customerid = this.customerId;
    }

    if (this.showCustomerSelect && !this.order.order.customerid) {
      alert('Please select a customer');
      return;
    }

    if (this.showDeliveryDate && !this.order.order.deliverydate) {
      alert('Please select a delivery date');
      return;
    }

    if (this.totalItemCount === 0) {
      alert('Please add at least one item to the order');
      return;
    }

    const formattedDate = this.datePipe.transform(new Date(), 'yyyy-MM-dd');
    if (!formattedDate) {
      console.error('Failed to format date');
      return;
    }
    this.order.order.orderdate = formattedDate;
    const payload: addOrderDto = JSON.parse(JSON.stringify(this.order));
    // Trial date is strictly optional: send null when empty so PostgreSQL DATE never fails
    payload.order.trialdate = payload.order.trialdate ? String(payload.order.trialdate).trim() : null;
    payload.order.samplegiven = Boolean(payload.order.samplegiven);
    payload.order.samplecount = payload.order.samplegiven ? Math.max(1, Number(payload.order.samplecount) || 1) : 0;
    payload.order.assignedemployeeid = payload.order.assignedemployeeid ? Number(payload.order.assignedemployeeid) : null;
    payload.order.employeenote = payload.order.assignedemployeeid
      ? (String(payload.order.employeenote || '').trim() || null)
      : null;
    payload.tops = (payload.tops || []).map(t => ({
      ...t,
      assignedemployeeid: t.assignedemployeeid ? Number(t.assignedemployeeid) : null,
      employeenote: t.assignedemployeeid ? (String(t.employeenote || '').trim() || null) : null
    }));
    payload.bottoms = (payload.bottoms || []).map(b => ({
      ...b,
      assignedemployeeid: b.assignedemployeeid ? Number(b.assignedemployeeid) : null,
      employeenote: b.assignedemployeeid ? (String(b.employeenote || '').trim() || null) : null
    }));
    this.calculateTotalPrice();
    payload.order.totalprice = this.order.order.totalprice;

    this.submitted.emit(payload);
  }
}
