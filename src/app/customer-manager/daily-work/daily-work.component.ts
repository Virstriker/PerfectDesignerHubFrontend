import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DailyWorkService } from '../../services/daily-work.service';
import { ResponseDto } from '../../interfaces/customer';
import { HttpClientModule } from '@angular/common/http';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface WorkEntry {
  id: number;
  name: string;
  employeeId:number;
  workDate: Date;
  workDetail: string;
  workAmount: number;
}

interface Employee {
  id: number;
  employeeName: string;
  employeename?: string;
}

@Component({
  selector: 'app-daily-work',
  standalone: true,
  imports: [CommonModule, FormsModule, HttpClientModule],
  providers:[DailyWorkService],
  templateUrl: './daily-work.component.html',
  styleUrl: './daily-work.component.css'
})
export class DailyWorkComponent implements OnInit {
  selectedEmployee: number = 0;
  selectedYear: number = new Date().getFullYear();
  selectedMonth: number = new Date().getMonth() + 1;
  workEntries: WorkEntry[] = [];
  showDialog = false;
  showAddEmployeeDialog = false;
  newEmployeeName = '';
  addingEmployee = false;
  copyMessage = '';
  employees: Employee[] = [
    { id: 1, employeeName: 'John Doe' },
    { id: 2, employeeName: 'Jane Smith' },
    { id: 3, employeeName: 'abc' }
  ];
  Withdraw:boolean = false;
  totalWork:number = 0;
  
  // Month and year options
  months: string[] = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  
  availableYears: number[] = [];

  constructor(private dailyWorkService:DailyWorkService){
    // Generate available years (current year and 2 years back)
    const currentYear = new Date().getFullYear();
    for (let i = currentYear; i >= currentYear - 2; i--) {
      this.availableYears.push(i);
    }
  }
  newWork = {
    employeeId: 0,
    workDetail: '',
    workAmount: 0
  };
  getDailyWorkOfEmployee(){
    const empId = Number(this.selectedEmployee);
    if (empId > 0 && this.selectedYear && this.selectedMonth) {
      this.dailyWorkService.getDailyWorksByMonth(empId, Number(this.selectedYear), Number(this.selectedMonth)).subscribe({
        next:(response:ResponseDto)=>{
          this.workEntries = response?.responseObject || [];
          this.totalWork = this.workEntries.reduce((sum, entry) => sum + Number(entry.workAmount || 0), 0);
        }
      });
    } else {
      this.workEntries = [];
      this.totalWork = 0;
    }
  }
  ngOnInit() {
    this.dailyWorkService.getEmployee().subscribe({
      next:(response:ResponseDto)=>{
        this.employees = (response.responseObject || []).map((e: any) => ({
          id: e.id,
          employeeName: e.employeeName || e.employeename || '',
          employeename: e.employeename || e.employeeName || ''
        }));
      }
    })
  }

  getGroupedWork() {
    const filtered = this.workEntries;
    return this.groupByWeek(filtered);
  }

  isDebit(amount: number): boolean {
    return amount < 0; // Returns true if the amount is negative
  }

  isCredit(amount: number): boolean {
    return amount > 0; // Returns true if the amount is positive
  }

  private groupByWeek(entries: WorkEntry[]) {
    const groups = new Map<string, WorkEntry[]>();
    
    entries.forEach(entry => {
      const weekStart = this.getWeekStart(entry.workDate);
      const key = weekStart.toISOString();
      
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key)?.push(entry);
    });

    return Array.from(groups.entries())
      .map(([key, work]) => ({
        weekStart: new Date(key),
        // Ensure workDate is a Date object before sorting
        work: work.sort((a, b) => new Date(b.workDate).getTime() - new Date(a.workDate).getTime())
      }))
      .sort((a, b) => b.weekStart.getTime() - a.weekStart.getTime());
  }

  private getWeekStart(date: Date): Date {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - d.getDay());
    return d;
  }

  openDialog() {
    this.showDialog = true;
  }

  closeDialog() {
    this.showDialog = false;
    this.newWork = { employeeId: 0, workDetail: '', workAmount: 0 };
  }

  openAddEmployeeDialog() {
    this.newEmployeeName = '';
    this.showAddEmployeeDialog = true;
  }

  closeAddEmployeeDialog() {
    this.showAddEmployeeDialog = false;
    this.newEmployeeName = '';
  }

  submitNewEmployee() {
    const name = this.newEmployeeName.trim();
    if (!name || this.addingEmployee) return;
    this.addingEmployee = true;
    this.dailyWorkService.addEmployee(name).subscribe({
      next: (res: ResponseDto) => {
        this.addingEmployee = false;
        if (res?.isSuccess && res.responseObject) {
          const added = {
            id: Number(res.responseObject.id),
            employeeName: res.responseObject.employeeName || res.responseObject.employeename || name,
            employeename: res.responseObject.employeename || res.responseObject.employeeName || name
          };
          this.employees = [...this.employees, added];
          this.selectedEmployee = added.id;
          this.closeAddEmployeeDialog();
          alert(`Employee added! ID: ${added.id} (${added.employeeName})`);
          this.getDailyWorkOfEmployee();
        } else {
          alert(res?.message || 'Could not add employee');
        }
      },
      error: () => {
        this.addingEmployee = false;
        alert('Could not add employee');
      }
    });
  }

  copyEmployeePortalLink() {
    if (!this.selectedEmployee) return;
    const link = `${window.location.origin}/employee/${this.selectedEmployee}`;
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(link).then(() => {
        this.copyMessage = `Copied: ${link}`;
        setTimeout(() => (this.copyMessage = ''), 3500);
      }).catch(() => {
        prompt('Copy Employee Portal Link:', link);
      });
    } else {
      prompt('Copy Employee Portal Link:', link);
    }
  }

  submitWork() {
    if (this.newWork.employeeId) {
      if(this.Withdraw){
        this.newWork.workAmount = this.newWork.workAmount - 2*this.newWork.workAmount;
      }
      this.dailyWorkService.addDailyWork(this.newWork).subscribe({
        next:(respone:ResponseDto)=>{
          if(respone.isSuccess){
            alert(respone.message);
            this.getDailyWorkOfEmployee();
            this.closeDialog();
          }else{
            alert(respone.message);
          }
        }
      });
      this.closeDialog();
    }
  }

  private formatDateDDMMYYYY(dateVal: any): string {
    if (!dateVal) return '';
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return String(dateVal);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  }

  downloadPDF() {
    if (!this.selectedEmployee || this.workEntries.length === 0) {
      alert('Please select an employee and ensure there is work data to download.');
      return;
    }

    const doc = new jsPDF();

    // Add title
    doc.setFontSize(18);
    doc.text('Employee Work Report', 20, 20);

    // Add employee and period info
    doc.setFontSize(12);
    const emp = this.employees.find(e => e.id.toString() === this.selectedEmployee.toString());
    const selectedEmployeeName = emp?.employeeName || emp?.employeename || 'Unknown';
    const monthName = this.months[this.selectedMonth - 1];
    doc.text(`Employee: ${selectedEmployeeName}`, 20, 35);
    doc.text(`Period: ${monthName} ${this.selectedYear}`, 20, 45);

    // Prepare table data
    const tableData = this.workEntries.map(work => [
      work.id.toString(),
      work.name,
      this.formatDateDDMMYYYY(work.workDate),
      work.workDetail,
      `₹${work.workAmount}`
    ]);

    // Add total row
    tableData.push(['', '', '', 'Total:', `₹${this.totalWork}`]);

    // Generate table
    autoTable(doc, {
      head: [['ID', 'Name', 'Date', 'Detail', 'Amount']],
      body: tableData,
      startY: 55,
      styles: {
        fontSize: 10,
        cellPadding: 3
      },
      headStyles: {
        fillColor: [66, 139, 202],
        textColor: [255, 255, 255]
      },
      alternateRowStyles: {
        fillColor: [245, 245, 245]
      },
      columnStyles: {
        0: { cellWidth: 20 }, // ID
        1: { cellWidth: 40 }, // Name
        2: { cellWidth: 30 }, // Date
        3: { cellWidth: 60 }, // Detail
        4: { cellWidth: 25 }  // Amount
      }
    });

    // Generate filename
    const filename = `employee_work_${selectedEmployeeName.replace(/\s+/g, '_')}_${monthName}_${this.selectedYear}.pdf`;

    // Save the PDF
    doc.save(filename);
  }
}
