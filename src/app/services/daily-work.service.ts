import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { constant } from '../constants/constants';
import { Observable } from 'rxjs';
import { ResponseDto } from '../interfaces/customer';

@Injectable({
  providedIn: 'root'
})
export class DailyWorkService {
  constructor(private http: HttpClient, private constant: constant) { }

  baseDailyOrderUrl: string = this.constant.Url + "EmployeeWork/";
  baseNodeWorkUrl: string = this.constant.pdfUrl + "employees/";
  private getAuthHeaders(): HttpHeaders {
    const token = localStorage.getItem('token');
    return new HttpHeaders({
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    });
  }
  getDailyWorks(id:number):Observable<ResponseDto>{
    var url = this.baseDailyOrderUrl+"this-month/"+id;
    return this.http.get<ResponseDto>(url,{headers:this.getAuthHeaders()});
  }

  getDailyWorksByMonth(employeeId: number, year: number, month: number): Observable<ResponseDto> {
    var url = `${this.baseNodeWorkUrl}${employeeId}/works?year=${year}&month=${month}`;
    return this.http.get<ResponseDto>(url, {headers: this.getAuthHeaders()});
  }
  addDailyWork(work:any):Observable<ResponseDto>{
    return this.http.post<ResponseDto>(this.baseDailyOrderUrl,work,{headers:this.getAuthHeaders()});
  }
  getEmployee():Observable<ResponseDto>{
    var url = this.constant.Url +"Employee/";
    return this.http.get<ResponseDto>(url,{headers:this.getAuthHeaders()})
  }
  addEmployee(employeeName: string): Observable<ResponseDto> {
    const url = this.constant.pdfUrl + 'employees';
    return this.http.post<ResponseDto>(url, { employeeName }, { headers: this.getAuthHeaders() });
  }

  // ---------- Public Employee / Karigar Portal (no auth) ----------
  getPublicEmployee(id: number): Observable<ResponseDto> {
    return this.http.get<ResponseDto>(`${this.constant.pdfUrl}public/employees/${id}`);
  }

  getPublicEmployeeLedger(id: number, year: number, month: number): Observable<ResponseDto> {
    return this.http.get<ResponseDto>(`${this.constant.pdfUrl}public/employees/${id}/ledger?year=${year}&month=${month}`);
  }

  getPublicEmployeeOrders(id: number, status: string = 'all'): Observable<ResponseDto> {
    return this.http.get<ResponseDto>(`${this.constant.pdfUrl}public/employees/${id}/orders?status=${status}`);
  }

  completePublicEmployeeOrder(employeeId: number, orderId: number): Observable<ResponseDto> {
    return this.http.put<ResponseDto>(`${this.constant.pdfUrl}public/employees/${employeeId}/orders/${orderId}/complete`, {});
  }
}
