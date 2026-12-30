import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { constant } from '../constants/constants';
import { ResponseDto } from '../interfaces/customer';
import { Observable, from } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import { addOrderDto, getOrderDto } from '../interfaces/order';


@Injectable({
  providedIn: 'root'
})
export class OrderServiceService {

  constructor(private http: HttpClient, private constant: constant) { }

  baseOrderUrl: string = this.constant.pdfUrl + "orders";
  uploadImageUrl: string = this.constant.pdfUrl + "upload-image";
  responseImage!:any;
  private getAuthHeaders(): HttpHeaders {
    const token = localStorage.getItem('token');
    return new HttpHeaders({
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    });
  }

  getAllOrders(): Observable<ResponseDto> {
    const url = this.baseOrderUrl;
    return this.http.get<ResponseDto>(url, { headers: this.getAuthHeaders() });
  }

  getAllOrderByCustomerId(customerId:number): Observable<ResponseDto> {
    const url = this.baseOrderUrl + "/customer/"+customerId;
    return this.http.get<ResponseDto>(url, { headers: this.getAuthHeaders() });
  }

  getOrderDetailsById(Id:number): Observable<ResponseDto> {
    const url = this.baseOrderUrl + "/"+Id;
    return this.http.get<ResponseDto>(url, { headers: this.getAuthHeaders() });
  }
  completeOrder(Id:number): Observable<ResponseDto> {
    const url = this.baseOrderUrl + "/CompleteOrder/"+Id;
    return this.http.get<ResponseDto>(url, { headers: this.getAuthHeaders() });
  }
  deleteImage(imageIdentifier: string): Observable<any> {
    if (!imageIdentifier) {
      return new Observable(obs => { obs.next(null); obs.complete(); });
    }
    let fileId = imageIdentifier;
    if (imageIdentifier.includes('/drive-image/')) {
      const parts = imageIdentifier.split('/drive-image/');
      fileId = parts[parts.length - 1].split('?')[0];
    } else if (imageIdentifier.includes('id=')) {
      const match = imageIdentifier.match(/id=([a-zA-Z0-9_-]+)/);
      if (match) fileId = match[1];
    }
    if (fileId.startsWith('blob:') || fileId.startsWith('data:')) {
      return new Observable(obs => { obs.next(null); obs.complete(); });
    }
    const url = `${this.constant.pdfUrl}drive-image/${fileId}`;
    return this.http.delete(url, { headers: this.getAuthHeaders() });
  }

  private compressImage(file: File): Promise<File> {
    const SKIP_THRESHOLD_BYTES = 800 * 1024; // 800 KB
    const TARGET_MAX_BYTES = 1024 * 1024;    // 1 MB
    const MAX_DIMENSION = 1600;

    if (!file || !(file instanceof File) || !file.type.startsWith('image/')) {
      return Promise.resolve(file);
    }
    if (file.type === 'image/gif' || file.type === 'image/svg+xml' || file.size <= SKIP_THRESHOLD_BYTES) {
      return Promise.resolve(file);
    }

    return new Promise((resolve) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();

      const cleanupAndResolve = (result: File) => {
        URL.revokeObjectURL(objectUrl);
        resolve(result);
      };

      img.onerror = () => cleanupAndResolve(file);

      img.onload = async () => {
        try {
          const renderToBlob = (maxDim: number, quality: number): Promise<Blob | null> => {
            let width = img.naturalWidth || img.width;
            let height = img.naturalHeight || img.height;
            if (width > maxDim || height > maxDim) {
              const scale = maxDim / Math.max(width, height);
              width = Math.max(1, Math.round(width * scale));
              height = Math.max(1, Math.round(height * scale));
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) return Promise.resolve(null);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);
            return new Promise((res) => canvas.toBlob((b) => res(b), 'image/jpeg', quality));
          };

          const attempts: Array<[number, number]> = [
            [MAX_DIMENSION, 0.82],
            [MAX_DIMENSION, 0.72],
            [MAX_DIMENSION, 0.62],
            [1200, 0.65],
            [1000, 0.55]
          ];

          let bestBlob: Blob | null = null;
          for (const [dim, q] of attempts) {
            const blob = await renderToBlob(dim, q);
            if (!blob) break;
            bestBlob = blob;
            if (blob.size <= TARGET_MAX_BYTES) break;
          }

          if (!bestBlob || bestBlob.size >= file.size) {
            cleanupAndResolve(file);
            return;
          }

          const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
          const compressedFile = new File([bestBlob], `${baseName}.jpg`, {
            type: 'image/jpeg',
            lastModified: Date.now()
          });
          cleanupAndResolve(compressedFile);
        } catch {
          cleanupAndResolve(file);
        }
      };

      img.src = objectUrl;
    });
  }

  getImageUrl(file: any): Observable<any> {
    return from(this.compressImage(file)).pipe(
      switchMap((processedFile) => {
        const formData: FormData = new FormData();
        formData.append('image', processedFile);
        return this.http.post(this.uploadImageUrl, formData);
      })
    );
  }

  searchOrder(id:any){
    const url = this.baseOrderUrl + "/search/"+id;
    return this.http.get<ResponseDto>(url, { headers: this.getAuthHeaders() });
  }

  addOrder(order:any): Observable<ResponseDto>{
    const url = this.baseOrderUrl;
    return this.http.post<ResponseDto>(url, order,{ headers: this.getAuthHeaders() });
  }
  // ---------- Public (no auth) ----------
  verifyPublicCustomer(id: number): Observable<ResponseDto> {
    return this.http.get<ResponseDto>(this.constant.pdfUrl + 'public/customers/' + id);
  }

  loginPublicCustomerByPhone(phone: string): Observable<ResponseDto> {
    return this.http.post<ResponseDto>(this.constant.pdfUrl + 'public/customer-login', { phone });
  }

  getPublicCustomerOrders(customerToken: string, customerId?: number | 'all'): Observable<ResponseDto> {
    const headers = new HttpHeaders({
      'Content-Type': 'application/json',
      'X-Customer-Token': customerToken
    });
    const qs = customerId && customerId !== 'all' ? `?customerId=${customerId}` : '';
    return this.http.get<ResponseDto>(this.constant.pdfUrl + 'public/customer-orders' + qs, { headers });
  }

  submitPublicOrder(payload: any): Observable<ResponseDto> {
    return this.http.post<ResponseDto>(this.constant.pdfUrl + 'public/orders', payload);
  }

  // ---------- Admin Employee Assignment ----------
  assignOrderEmployees(orderId: number, payload: {
    assignedemployeeid?: number | null;
    employeenote?: string | null;
    applyToAllItems?: boolean;
    topAssignments?: Array<{ id: number; assignedemployeeid: number | null; employeenote?: string | null }>;
    bottomAssignments?: Array<{ id: number; assignedemployeeid: number | null; employeenote?: string | null }>;
  }): Observable<ResponseDto> {
    return this.http.put<ResponseDto>(`${this.baseOrderUrl}/${orderId}/assign`, payload, { headers: this.getAuthHeaders() });
  }

  // ---------- Approvals (admin) ----------
  getPendingOrders(): Observable<ResponseDto> {
    return this.http.get<ResponseDto>(this.constant.pdfUrl + 'pending-orders', { headers: this.getAuthHeaders() });
  }

  getPendingCount(): Observable<ResponseDto> {
    return this.http.get<ResponseDto>(this.constant.pdfUrl + 'pending-orders/count', { headers: this.getAuthHeaders() });
  }

  getPendingOrder(id: number): Observable<ResponseDto> {
    return this.http.get<ResponseDto>(this.constant.pdfUrl + 'pending-orders/' + id, { headers: this.getAuthHeaders() });
  }

  approvePendingOrder(id: number, order: any): Observable<ResponseDto> {
    return this.http.post<ResponseDto>(this.constant.pdfUrl + 'pending-orders/' + id + '/approve', order, { headers: this.getAuthHeaders() });
  }

  rejectPendingOrder(id: number): Observable<ResponseDto> {
    return this.http.post<ResponseDto>(this.constant.pdfUrl + 'pending-orders/' + id + '/reject', {}, { headers: this.getAuthHeaders() });
  }

  getFilterOrders(order: any): Observable<ResponseDto> {
    const url = this.baseOrderUrl + "/date-range";
    const options = {
      headers: this.getAuthHeaders(),
      timeout: 20000  // Timeout set to 20 seconds
    };
    return this.http.post<ResponseDto>(url, order, options);
  }
  
  getTinyUrl(url:any): Observable<any>{
    const tinyUrl = this.constant.pdfUrl+'create-tiny-url';
    return this.http.post(tinyUrl, {
      url: url
    });
  }

  generatePdf(data:any): void {
    const pdfWindow = this.openPdfWindowForIOS();
    const headers = new HttpHeaders({
      'Content-Type': 'application/json'
    });
    const url = this.constant.pdfUrl+'generate-pdf';
    this.http.post(url, data, { headers, responseType: 'arraybuffer' })
      .subscribe(response => {
        const blob = new Blob([response], { type: 'application/pdf' });
        this.openPdf(blob, data.name, pdfWindow);
      }, error => {
        pdfWindow?.close();
        console.error('Error generating PDF:', error);
        alert('Unable to generate the PDF. Please try again.');
      });
  }
  generateReadyMeasurmentPdf(data:any): void {
    const pdfWindow = this.openPdfWindowForIOS();
    const headers = new HttpHeaders({
      'Content-Type': 'application/json'
    });
    const url = this.constant.pdfUrl+'generate-measurements-pdf';
    this.http.post(url, data, { headers, responseType: 'arraybuffer' })
      .subscribe(response => {
        const blob = new Blob([response], { type: 'application/pdf' });
        this.openPdf(blob, `${data.customerName}-${data.id}.pdf`, pdfWindow);
      }, error => {
        pdfWindow?.close();
        console.error('Error generating PDF:', error);
        alert('Unable to generate the PDF. Please try again.');
      });
  }

  updateOrder(updatedOrder: getOrderDto): Observable<ResponseDto> {
    const url = `${this.baseOrderUrl}`;
    return this.http.put<ResponseDto>(url, updatedOrder, { headers: this.getAuthHeaders() });
  }

  generatePdfForOrder(orderId: number): Observable<Blob> {
    const url = `${this.baseOrderUrl}/${orderId}/generate-pdfs`;
    const headers = new HttpHeaders({
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${localStorage.getItem('token')}`
    });
    return this.http.get<Blob>(url, { headers, responseType: 'blob' as 'json' });
  }

  downloadPdf(orderId: number): void {
    const pdfWindow = this.openPdfWindowForIOS();
    this.generatePdfForOrder(orderId).subscribe(
      (response: Blob) => {
        const blob = new Blob([response], { type: 'application/pdf' });
        this.openPdf(blob, `order_${orderId}.pdf`, pdfWindow);
      },
      error => {
        pdfWindow?.close();
        console.error('Error downloading PDF:', error);
        alert('Unable to download the PDF. Please try again.');
      }
    );
  }

  private openPdfWindowForIOS(): Window | null {
    if (typeof navigator === 'undefined') {
      return null;
    }

    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    return isIOS ? window.open('', '_blank') : null;
  }

  private openPdf(blob: Blob, filename: string, pdfWindow: Window | null): void {
    const objectUrl = window.URL.createObjectURL(blob);
    if (pdfWindow && !pdfWindow.closed) {
      pdfWindow.location.href = objectUrl;
      window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 5 * 60 * 1000);
      return;
    }

    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
  }
}
