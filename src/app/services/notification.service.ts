import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { constant } from '../constants/constants';
import { ResponseDto } from '../interfaces/customer';
import { NotificationPayload } from '../interfaces/notification';

@Injectable({
  providedIn: 'root'
})
export class NotificationService {
  readonly data$ = new BehaviorSubject<NotificationPayload | null>(null);
  readonly loading$ = new BehaviorSubject<boolean>(false);
  readonly error$ = new BehaviorSubject<string | null>(null);

  private inFlight = false;

  constructor(private http: HttpClient, private constant: constant) {}

  refresh(days = 7): void {
    const token = localStorage.getItem('token');
    if (!token || this.inFlight) {
      return;
    }

    this.inFlight = true;
    this.loading$.next(true);
    this.error$.next(null);

    const headers = new HttpHeaders({
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    });

    this.http
      .get<ResponseDto>(`${this.constant.pdfUrl}notifications?days=${days}`, { headers })
      .pipe(
        finalize(() => {
          this.inFlight = false;
          this.loading$.next(false);
        })
      )
      .subscribe({
        next: (response: ResponseDto) => {
          if (response.isSuccess && response.responseObject) {
            this.data$.next(response.responseObject as NotificationPayload);
            this.error$.next(null);
          } else {
            this.error$.next(response.message || 'Could not load notifications');
          }
        },
        error: () => {
          this.error$.next('Failed to load notifications');
        }
      });
  }

  clear(): void {
    this.inFlight = false;
    this.loading$.next(false);
    this.data$.next(null);
    this.error$.next(null);
  }
}
