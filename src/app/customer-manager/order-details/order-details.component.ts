import { Component, OnInit } from '@angular/core';
import { Order, TopItem, BottomItem, addOrderDto, getOrderDto } from '../../interfaces/order';
import { ResponseDto } from '../../interfaces/customer';
import { OrderServiceService } from '../../services/order-service.service';
import { DailyWorkService } from '../../services/daily-work.service';
import { CommonModule, NgFor, NgIf, DatePipe, CurrencyPipe } from '@angular/common';
import { HttpClientModule } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterModule, Router } from '@angular/router';
import { AddItemDialogComponent } from '../add-order/add-item-dialog/add-item-dialog.component';
import { LoaderComponentComponent } from '../../loader-component/loader-component.component';

@Component({
  selector: 'app-order-details',
  standalone: true,
  imports: [NgFor, NgIf, CommonModule, FormsModule, RouterModule, HttpClientModule, AddItemDialogComponent, LoaderComponentComponent],
  providers: [OrderServiceService, DailyWorkService, LoaderComponentComponent, DatePipe, CurrencyPipe],
  templateUrl: './order-details.component.html',
  styleUrls: ['./order-details.component.css']
})
export class OrderDetailsComponent implements OnInit {
  order: getOrderDto = {
    order: {
      customerid: 0,
      customer: '',
      branchname: 'Main',
      orderdate: '',
      deliverydate: '',
      trialdate: null,
      samplegiven: false,
      samplecount: 0,
      assignedemployeeid: null,
      assignedemployeename: null,
      employeenote: null,
      totalprice: 0,
      orderstatus: 0,
      phonenumber: 0
    },
    tops: [],
    bottoms: []
  };
  employees: Array<{ id: number; employeeName: string }> = [];
  loading: boolean = true;
  orderId!: number;
  isEditing = false;
  originalOrder: addOrderDto | null = null;
  showItemDialog = false;
  showWhatsAppDialog = false;
  showQRDialog = false;
  editingItemType: 'top' | 'bottom' | null = null;
  editingItemData: any = null;
  qrCodeUrl: string = '';
  popupImageUrl: string = '';
  showImagePopup = false;
  toastMessage: string = '';
  private toastTimeout: ReturnType<typeof setTimeout> | null = null;

  showAssignNoteDialog = false;
  assignNoteDraft = '';
  assignNoteSaving = false;
  pendingAssignment: {
    scope: 'order' | 'top' | 'bottom';
    employeeId: number;
    employeeName: string;
    item?: TopItem | BottomItem;
    itemLabel?: string;
    previousEmployeeId: number | null;
    previousEmployeeName: string | null;
    previousNote: string | null;
    isEditingNoteOnly?: boolean;
  } | null = null;

  constructor(
    private orderService: OrderServiceService,
    private dailyWorkService: DailyWorkService,
    private route: ActivatedRoute,
    private router: Router
  ) { }

  ngOnInit(): void {
    this.loadEmployees();
    this.route.params.subscribe(params => {
      this.orderId = Number(params['id']);
      this.loadOrderDetails();
    });
  }

  loadEmployees(): void {
    this.dailyWorkService.getEmployee().subscribe({
      next: (res: ResponseDto) => {
        if (res?.isSuccess && Array.isArray(res.responseObject)) {
          this.employees = res.responseObject.map((e: any) => ({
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

  get hasSampleGarment(): boolean {
    return Boolean(this.order?.order?.samplegiven) && Number(this.order?.order?.samplecount || 0) > 0;
  }

  get sampleLabel(): string {
    const count = Number(this.order?.order?.samplecount || 0);
    return count === 1 ? '1 Sample Garment' : `${count} Sample Garments`;
  }

  onSampleToggle(): void {
    if (this.order.order.samplegiven) {
      if (!this.order.order.samplecount || Number(this.order.order.samplecount) < 1) {
        this.order.order.samplecount = 1;
      }
    } else {
      this.order.order.samplecount = 0;
    }
  }

  onOrderEmployeeChange(empId: number | null): void {
    const prevEmpId = this.order.order.assignedemployeeid ? Number(this.order.order.assignedemployeeid) : null;
    const prevEmpName = this.order.order.assignedemployeename || null;
    const prevNote = this.order.order.employeenote || null;
    const nextEmpId = empId ? Number(empId) : null;

    if (nextEmpId === null) {
      this.order.order.assignedemployeeid = null;
      this.order.order.assignedemployeename = null;
      this.order.order.employeenote = null;

      if (!this.isEditing) {
        this.orderService.assignOrderEmployees(this.orderId, {
          assignedemployeeid: null,
          employeenote: null
        }).subscribe({
          next: (res: ResponseDto) => {
            if (res.isSuccess && res.responseObject) {
              this.order = res.responseObject;
              this.showToast('Order unassigned');
            } else {
              this.order.order.assignedemployeeid = prevEmpId;
              this.order.order.assignedemployeename = prevEmpName;
              this.order.order.employeenote = prevNote;
              this.showToast(res.message || 'Could not update assignment');
            }
          },
          error: () => {
            this.order.order.assignedemployeeid = prevEmpId;
            this.order.order.assignedemployeename = prevEmpName;
            this.order.order.employeenote = prevNote;
            this.showToast('Failed to update order assignment');
          }
        });
      }
      return;
    }

    const nextEmpName = this.getEmployeeName(nextEmpId);
    // Update model first so Angular resets the native <select> cleanly if cancelled
    this.order.order.assignedemployeeid = nextEmpId;
    this.order.order.assignedemployeename = nextEmpName;
    this.pendingAssignment = {
      scope: 'order',
      employeeId: nextEmpId,
      employeeName: nextEmpName,
      previousEmployeeId: prevEmpId,
      previousEmployeeName: prevEmpName,
      previousNote: prevNote,
      isEditingNoteOnly: false
    };
    this.assignNoteDraft = prevEmpId === nextEmpId ? (prevNote || '') : '';
    this.showAssignNoteDialog = true;
  }

  onItemEmployeeChange(type: 'top' | 'bottom', item: TopItem | BottomItem, empId: number | null): void {
    const prevEmpId = item.assignedemployeeid ? Number(item.assignedemployeeid) : null;
    const prevEmpName = item.assignedemployeename || null;
    const prevNote = item.employeenote || null;
    const normalized = empId ? Number(empId) : null;

    if (normalized === null) {
      item.assignedemployeeid = null;
      item.assignedemployeename = null;
      item.employeenote = null;

      if (!this.isEditing && item.id) {
        const payload = type === 'top'
          ? { topAssignments: [{ id: item.id, assignedemployeeid: null, employeenote: null }] }
          : { bottomAssignments: [{ id: item.id, assignedemployeeid: null, employeenote: null }] };

        this.orderService.assignOrderEmployees(this.orderId, payload).subscribe({
          next: (res: ResponseDto) => {
            if (res.isSuccess && res.responseObject) {
              this.order = res.responseObject;
              const effName = this.order.order.assignedemployeename || 'Unassigned';
              this.showToast(`${item.item} assigned to ${effName}`);
            } else {
              item.assignedemployeeid = prevEmpId;
              item.assignedemployeename = prevEmpName;
              item.employeenote = prevNote;
              this.showToast(res.message || 'Could not assign item');
            }
          },
          error: () => {
            item.assignedemployeeid = prevEmpId;
            item.assignedemployeename = prevEmpName;
            item.employeenote = prevNote;
            this.showToast('Failed to update item assignment');
          }
        });
      }
      return;
    }

    const nextEmpName = this.getEmployeeName(normalized);
    // Update model first so Angular resets the native <select> cleanly if cancelled
    item.assignedemployeeid = normalized;
    item.assignedemployeename = nextEmpName;
    this.pendingAssignment = {
      scope: type,
      employeeId: normalized,
      employeeName: nextEmpName,
      item,
      itemLabel: item.item,
      previousEmployeeId: prevEmpId,
      previousEmployeeName: prevEmpName,
      previousNote: prevNote,
      isEditingNoteOnly: false
    };
    this.assignNoteDraft = prevEmpId === normalized ? (prevNote || '') : '';
    this.showAssignNoteDialog = true;
  }

  openEditAssignNote(scope: 'order' | 'top' | 'bottom', item?: TopItem | BottomItem): void {
    if (scope === 'order') {
      const empId = this.order.order.assignedemployeeid ? Number(this.order.order.assignedemployeeid) : null;
      if (!empId) return;
      const empName = this.order.order.assignedemployeename || this.getEmployeeName(empId);
      const currentNote = this.order.order.employeenote || null;
      this.pendingAssignment = {
        scope: 'order',
        employeeId: empId,
        employeeName: empName,
        previousEmployeeId: empId,
        previousEmployeeName: empName,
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
    const empName = item.assignedemployeename || this.getEmployeeName(empId);
    const currentNote = item.employeenote || null;
    this.pendingAssignment = {
      scope,
      employeeId: empId,
      employeeName: empName,
      item,
      itemLabel: item.item,
      previousEmployeeId: empId,
      previousEmployeeName: empName,
      previousNote: currentNote,
      isEditingNoteOnly: true
    };
    this.assignNoteDraft = currentNote || '';
    this.showAssignNoteDialog = true;
  }

  private restorePendingAssignment(pa: NonNullable<typeof this.pendingAssignment>): void {
    if (pa.scope === 'order') {
      this.order.order.assignedemployeeid = pa.previousEmployeeId;
      this.order.order.assignedemployeename = pa.previousEmployeeName;
      this.order.order.employeenote = pa.previousNote;
    } else if (pa.item) {
      pa.item.assignedemployeeid = pa.previousEmployeeId;
      pa.item.assignedemployeename = pa.previousEmployeeName;
      pa.item.employeenote = pa.previousNote;
    }
  }

  cancelAssignNoteDialog(): void {
    if (this.assignNoteSaving) return;
    if (this.pendingAssignment) {
      this.restorePendingAssignment(this.pendingAssignment);
    }
    this.showAssignNoteDialog = false;
    this.pendingAssignment = null;
    this.assignNoteDraft = '';
  }

  confirmAssignNoteDialog(): void {
    if (!this.pendingAssignment || this.assignNoteSaving) return;
    const pa = this.pendingAssignment;
    const cleanNote = this.assignNoteDraft.trim() || null;

    if (pa.scope === 'order') {
      this.order.order.assignedemployeeid = pa.employeeId;
      this.order.order.assignedemployeename = pa.employeeName;
      this.order.order.employeenote = cleanNote;
    } else if (pa.item) {
      pa.item.assignedemployeeid = pa.employeeId;
      pa.item.assignedemployeename = pa.employeeName;
      pa.item.employeenote = cleanNote;
    }

    if (this.isEditing || (pa.scope !== 'order' && !pa.item?.id)) {
      this.showAssignNoteDialog = false;
      this.pendingAssignment = null;
      this.assignNoteDraft = '';
      this.showToast('Note saved. Click Save to apply changes.');
      return;
    }

    const payload = pa.scope === 'order'
      ? { assignedemployeeid: pa.employeeId, employeenote: cleanNote }
      : pa.scope === 'top'
        ? { topAssignments: [{ id: pa.item!.id!, assignedemployeeid: pa.employeeId, employeenote: cleanNote }] }
        : { bottomAssignments: [{ id: pa.item!.id!, assignedemployeeid: pa.employeeId, employeenote: cleanNote }] };

    this.assignNoteSaving = true;
    this.orderService.assignOrderEmployees(this.orderId, payload).subscribe({
      next: (res: ResponseDto) => {
        this.assignNoteSaving = false;
        if (res.isSuccess && res.responseObject) {
          this.order = res.responseObject;
          const msg = pa.isEditingNoteOnly
            ? 'Employee note updated'
            : pa.scope === 'order'
              ? `Order assigned to ${pa.employeeName}`
              : `${pa.itemLabel || 'Item'} assigned to ${pa.employeeName}`;
          this.showToast(msg);
        } else {
          this.restorePendingAssignment(pa);
          this.showToast(res.message || 'Could not update assignment');
        }
        this.showAssignNoteDialog = false;
        this.pendingAssignment = null;
        this.assignNoteDraft = '';
      },
      error: () => {
        this.assignNoteSaving = false;
        this.restorePendingAssignment(pa);
        this.showAssignNoteDialog = false;
        this.pendingAssignment = null;
        this.assignNoteDraft = '';
        this.showToast('Failed to update employee assignment');
      }
    });
  }

  get totalItemCount(): number {
    return (this.order.tops?.length || 0) + (this.order.bottoms?.length || 0);
  }

  isOverdue(): boolean {
    if (!this.order?.order?.deliverydate) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const delivery = new Date(this.order.order.deliverydate);
    delivery.setHours(0, 0, 0, 0);
    const status = Number(this.order.order.orderstatus);
    return (status === 1 || status === 2 || status === 4) && delivery < today;
  }

  getStatusText(status: number): string {
    if (status === 1) return 'Active';
    if (status === 2) return 'Completed';
    if (status === 3) return 'Delivered';
    if (status === 4) return 'Completed By Employee';
    return 'Unknown';
  }

  getStatusClass(status: number): string {
    if (status === 1) return 's-active';
    if (status === 2) return 's-completed';
    if (status === 3) return 's-delivered';
    if (status === 4) return 's-emp-completed';
    return '';
  }

  getCustomerInitials(): string {
    const name = this.order?.order?.customer || '';
    if (!name) return 'C';
    const parts = name.trim().split(' ');
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }

  loadOrderDetails() {
    this.loading = true;
    this.orderService.getOrderDetailsById(this.orderId).subscribe({
      next: (response: ResponseDto) => {
        if (response.isSuccess) {
          this.order = response.responseObject;
        }
        this.loading = false;
      },
      error: (error: any) => {
        console.error('Error loading order details:', error);
        this.loading = false;
      }
    });
  }

  toggleEdit() {
    this.isEditing = !this.isEditing;
    if (this.isEditing) {
      this.originalOrder = JSON.parse(JSON.stringify(this.order));
    }
  }

  cancelEdit() {
    if (this.originalOrder) {
      this.order = JSON.parse(JSON.stringify(this.originalOrder));
    }
    this.isEditing = false;
  }

  openItemPopup() {
    this.editingItemType = null;
    this.editingItemData = null;
    this.showItemDialog = true;
  }

  closeItemDialog() {
    this.showItemDialog = false;
    this.editingItemType = null;
    this.editingItemData = null;
  }

  editItem(type: 'top' | 'bottom', index: number) {
    this.editingItemType = type;
    this.editingItemData = type === 'top' ?
      { ...this.order.tops[index] } :
      { ...this.order.bottoms[index] };
    this.editingItemData._index = index;
    this.showItemDialog = true;
  }

  deleteItem(type: string, index: number) {
    if (confirm('Are you sure you want to delete this item?')) {
      if (type === 'top') {
        this.order.tops.splice(index, 1);
      } else {
        this.order.bottoms.splice(index, 1);
      }
      this.order.order.totalprice = this.calculateTotalPrice();
    }
  }

  onItemSaved(event: any) {
    const index = this.editingItemData?._index;
    const itemType = event.type || this.editingItemType;

    if (itemType === 'top') {
      if (index !== undefined) {
        const existing = this.order.tops[index];
        const itemToUpdate = {
          ...(existing?.id ? { id: existing.id } : {}),
          ...(existing?.ordertableid ? { ordertableid: existing.ordertableid } : {}),
          ...(existing?.assignedemployeeid !== undefined ? { assignedemployeeid: existing.assignedemployeeid } : {}),
          ...(existing?.assignedemployeename !== undefined ? { assignedemployeename: existing.assignedemployeename } : {}),
          ...(existing?.employeenote !== undefined ? { employeenote: existing.employeenote } : {}),
          ...event.item
        };
        delete itemToUpdate._index;
        this.order.tops[index] = itemToUpdate;
      } else {
        const newItem = { ...event.item };
        delete newItem._index;
        delete newItem.id;
        this.order.tops.push(newItem);
      }
    } else {
      if (index !== undefined) {
        const existing = this.order.bottoms[index];
        const itemToUpdate = {
          ...(existing?.id ? { id: existing.id } : {}),
          ...(existing?.ordertableid ? { ordertableid: existing.ordertableid } : {}),
          ...(existing?.assignedemployeeid !== undefined ? { assignedemployeeid: existing.assignedemployeeid } : {}),
          ...(existing?.assignedemployeename !== undefined ? { assignedemployeename: existing.assignedemployeename } : {}),
          ...(existing?.employeenote !== undefined ? { employeenote: existing.employeenote } : {}),
          ...event.item
        };
        delete itemToUpdate._index;
        this.order.bottoms[index] = itemToUpdate;
      } else {
        const newItem = { ...event.item };
        delete newItem._index;
        delete newItem.id;
        this.order.bottoms.push(newItem);
      }
    }

    this.order.order.totalprice = this.calculateTotalPrice();
    this.closeItemDialog();
  }

  calculateTotalPrice(): number {
    const topsTotal = this.order.tops.reduce((sum, item) => sum + (item.price || 0), 0);
    const bottomsTotal = this.order.bottoms.reduce((sum, item) => sum + (item.price || 0), 0);
    return topsTotal + bottomsTotal;
  }

  completeOrder() {
    this.orderService.completeOrder(this.orderId).subscribe({
      next: (response: ResponseDto) => {
        if (response.isSuccess) {
          this.loadOrderDetails();
        }
      },
      error: (error: any) => {
        console.error('Error completing order:', error);
      }
    });
  }

  goBack() {
    this.router.navigateByUrl('/customer-manager/order');
  }

  saveChanges() {
    if (this.loading) return;
    this.order.order.totalprice = this.calculateTotalPrice();
    this.order.order.trialdate = this.order.order.trialdate ? String(this.order.order.trialdate).split('T')[0] : null;
    this.order.order.samplegiven = Boolean(this.order.order.samplegiven);
    this.order.order.samplecount = this.order.order.samplegiven ? Math.max(1, Number(this.order.order.samplecount) || 1) : 0;
    this.order.order.assignedemployeeid = this.order.order.assignedemployeeid ? Number(this.order.order.assignedemployeeid) : null;
    this.loading = true;
    this.orderService.updateOrder(this.order).subscribe({
      next: (response: ResponseDto) => {
        this.loading = false;
        if (response.isSuccess) {
          if (response.responseObject) {
            this.order = response.responseObject;
          }
          this.isEditing = false;
          this.originalOrder = JSON.parse(JSON.stringify(this.order));
          alert('Order updated successfully!');
        } else {
          alert(response.message || 'Error updating order. Please try again.');
        }
      },
      error: (error: any) => {
        this.loading = false;
        console.error('Error updating order:', error);
        alert('An unexpected error occurred. Please try again later.');
      }
    });
  }

  updateOrderStatus(newStatus: number) {
    this.order.order.orderstatus = newStatus;
    this.saveChanges();
  }

  askForWhatsAppAndUpdateStatus() {
    this.showWhatsAppDialog = true;
  }

  closeWhatsAppDialog(sendMessage: boolean) {
    this.showWhatsAppDialog = false;
    if (sendMessage) {
      this.sendWhatsAppMessage();
    }
    this.updateOrderStatus(3);
  }

  showQRCode() {
    const upiLink = `upi://pay?pa=vijaygohel202@oksbi&pn=vijay gohelk&am=${this.order.order.totalprice}&cu=INR`;
    this.qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=${encodeURIComponent(upiLink)}`;
    this.showQRDialog = true;
  }

  closeQRDialog() {
    this.showQRDialog = false;
  }

  printItem(item: TopItem | BottomItem) {
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      const itemFields: { label: string; value: any }[] = [];
      if (this.order.order.trialdate) {
        const td = new Date(this.order.order.trialdate);
        if (!isNaN(td.getTime())) {
          const dd = String(td.getDate()).padStart(2, '0');
          const mm = String(td.getMonth() + 1).padStart(2, '0');
          itemFields.push({ label: 'Trial', value: `${dd}/${mm}/${td.getFullYear()}` });
        }
      }
      if (isTopItem(item)) {
        const isBlouse = String(item.item || '').trim().toLowerCase() === 'blouse';
        Object.entries(item).forEach(([key, value]) => {
          if (value !== null && value !== undefined && value !== 0 && value !== '' && key !== 'clothimage' && key !== 'designimage' && key !== 'price' && key !== 'id' && key !== 'ordertableid' && key !== 'assignedemployeeid' && key !== 'assignedemployeename' && key !== 'employeenote') {
            if (isBlouse && (key === 'astar' || key === 'sidecut')) return;
            if (!isBlouse && (key === 'dori' || key === 'pad' || key === 'openingside' || key === 'style')) return;
            if (typeof value === 'boolean') {
              itemFields.push({ label: key.charAt(0).toUpperCase() + key.slice(1), value: value ? 'Yes' : 'No' });
            } else if (key === 'frontneckdesign') {
              itemFields.push({ label: 'FNeck', value });
            } else if (key === 'backneckdesign') {
              itemFields.push({ label: 'BNeck', value });
            } else if (key === 'openingside') {
              itemFields.push({ label: 'Open', value });
            } else {
              itemFields.push({ label: key.charAt(0).toUpperCase() + key.slice(1), value });
            }
          }
        });
      } else if (isBottomItem(item)) {
        Object.entries(item).forEach(([key, value]) => {
          if (value !== null && value !== undefined && value !== 0 && value !== '' && key !== 'designimage' && key !== 'price' && key !== 'id' && key !== 'ordertableid' && key !== 'assignedemployeeid' && key !== 'assignedemployeename' && key !== 'employeenote') {
            if (typeof value === 'boolean') {
              itemFields.push({ label: key.charAt(0).toUpperCase() + key.slice(1), value: value ? 'Yes' : 'No' });
            } else {
              itemFields.push({ label: key.charAt(0).toUpperCase() + key.slice(1), value });
            }
          }
        });
      }

      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>Print Item</title>
            <style>
              body {
                font-family: monospace;
                font-size: 16px;
                font-weight: bold;
                padding: 8px;
                margin: 0;
                color: black;
              }
               .customer-name {
                  text-align: start;
                  font-size: 18px;
                  margin-bottom: 8px;
                }
              .separator {
                border-top: 1px solid black;
                margin: 4px 0;
              }
              pre {
                white-space: pre-line;
                margin: 0;
                letter-spacing: -0.5px;
              }
            </style>
          </head>
          <body>
            <div class="customer-name">${this.order.order.customer}</div>
            ${this.hasSampleGarment ? `<div style="border:1px solid black;padding:3px 5px;margin-bottom:6px;font-size:13px;">*** SAMPLE GARMENT ATTACHED (Qty: ${this.order.order.samplecount}) ***</div>` : ''}
            <div class="separator"></div>
            <pre>${itemFields.map(field => `${field.label}: ${field.value}`).join('\n')}</pre>
            <script>
              window.onload = function() {
                window.print();
                window.onafterprint = function() {
                  window.close();
                };
              };
            </script>
          </body>
        </html>
      `);
      printWindow.document.close();
    } else {
      alert('Please allow popups for this website to print items.');
    }
  }

  private isMobileScreen(): boolean {
    const isSmallScreen =
      (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 768px)').matches) ||
      window.innerWidth <= 768;
    const isMobileUA = /Android|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
    return isSmallScreen || isMobileUA;
  }

  private async copyToClipboard(text: string): Promise<boolean> {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall back to execCommand when clipboard API rejects (e.g. expired user gesture)
      }
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.readOnly = true;
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    textarea.style.fontSize = '16px';
    document.body.appendChild(textarea);

    try {
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      document.body.removeChild(textarea);
    }
  }

  private showToast(message: string, durationMs: number = 4000): void {
    this.toastMessage = message;
    if (this.toastTimeout) {
      clearTimeout(this.toastTimeout);
    }
    this.toastTimeout = setTimeout(() => {
      this.toastMessage = '';
      this.toastTimeout = null;
    }, durationMs);
  }

  async sendWhatsAppMessage() {
    const phoneNumber = (this.order.order.phonenumber || '').toString().replace(/[^0-9]/g, '');

    let message = ' *PERFECT DESIGNER HUB* \n\n';
    message += '*Order Details*\n';
    message += '----------------------------\n\n';

    message += '```Item Name         Price```\n';
    message += '```-----------------------```\n';

    this.order.tops.forEach(item => {
      const itemName = `${item.item}`.padEnd(15, ' ');
      message += '```' + itemName + ' ₹' + (item.price || 0).toString().padStart(6, ' ') + '```\n';
    });

    this.order.bottoms.forEach(item => {
      const itemName = `${item.item}`.padEnd(15, ' ');
      message += '```' + itemName + ' ₹' + (item.price || 0).toString().padStart(6, ' ') + '```\n';
    });

    message += '```-----------------------```\n';
    message += '```Total           ₹' + (this.order.order.totalprice || 0).toString().padStart(6, ' ') + '```\n\n';

    try {
      const response: any = await this.orderService.getTinyUrl(this.order.order.totalprice.toString()).toPromise();
      if (response && response.isSuccess) {
        message += '```Pay Here: ' + response.responseObject + '```\n\n';
      }
    } catch (e) {
      console.warn('TinyURL fetch failed, proceeding without it', e);
    }

    message += '_Thank you for shopping at_\n';
    message += '*PERFECT DESIGNER HUB*\n';
    message += 'Visit us again soon! ';

    const copied = await this.copyToClipboard(message);
    if (copied) {
      this.showToast("Bill message copied to clipboard. Paste it if WhatsApp doesn't prefill.");
    }

    const formattedPhone = phoneNumber.startsWith('91') ? phoneNumber : `91${phoneNumber}`;
    if (this.isMobileScreen()) {
      const mobileWhatsappUrl = `https://api.whatsapp.com/send?phone=${formattedPhone}&text=${encodeURIComponent(message)}`;
      const opened = window.open(mobileWhatsappUrl, '_blank');
      if (!opened) {
        window.location.href = mobileWhatsappUrl;
      }
    } else {
      const webWhatsappUrl = `https://web.whatsapp.com/send?phone=${formattedPhone}&text=${encodeURIComponent(message)}`;
      window.open(webWhatsappUrl, '_blank');
    }
  }

  downloadPdf(orderId: number): void {
    const id = orderId || this.orderId;
    this.orderService.downloadPdf(id);
  }

  openImagePopup(imageUrl: string): void {
    this.popupImageUrl = imageUrl;
    this.showImagePopup = true;
  }

  closeImagePopup(): void {
    this.showImagePopup = false;
    this.popupImageUrl = '';
  }
}

function isTopItem(item: TopItem | BottomItem): item is TopItem {
  return 'frontneckdesign' in item || 'backneckdesign' in item || 'sleeve' in item;
}

function isBottomItem(item: TopItem | BottomItem): item is BottomItem {
  return !isTopItem(item);
}
