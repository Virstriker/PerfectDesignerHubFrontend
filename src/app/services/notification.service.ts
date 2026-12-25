import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { constant } from '../constants/constants';
import { ResponseDto } from '../interfaces/customer';
import { LastBackupInfo, NotificationPayload } from '../interfaces/notification';

const BACKUP_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
const BACKUP_TRIGGER_COOLDOWN_MS = 5 * 60 * 1000;
const BACKUP_COOLDOWN_KEY = 'pdh_last_backup_trigger_ms';

@Injectable({
  providedIn: 'root'
})
export class NotificationService {
  readonly data$ = new BehaviorSubject<NotificationPayload | null>(null);
  readonly loading$ = new BehaviorSubject<boolean>(false);
  readonly error$ = new BehaviorSubject<string | null>(null);
  readonly lastBackup$ = new BehaviorSubject<LastBackupInfo | null>(null);
  readonly backupLoaded$ = new BehaviorSubject<boolean>(false);

  private inFlight = false;
  private backupTriggered = false;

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
            const payload = response.responseObject as NotificationPayload;
            this.data$.next(payload);
            this.error$.next(null);

            const lastBackup = payload.lastBackup ?? null;
            this.lastBackup$.next(lastBackup);
            this.backupLoaded$.next(true);
            this.maybeTriggerSilentBackup(lastBackup, headers);
          } else {
            this.error$.next(response.message || 'Could not load notifications');
          }
        },
        error: () => {
          this.error$.next('Failed to load notifications');
        }
      });
  }

  private maybeTriggerSilentBackup(lastBackup: LastBackupInfo | null, headers: HttpHeaders): void {
    const completedAt = lastBackup?.completed_at ? new Date(lastBackup.completed_at).getTime() : NaN;
    const isDue = !Number.isFinite(completedAt) || Date.now() - completedAt >= BACKUP_INTERVAL_MS;

    if (!isDue || this.backupTriggered) {
      return;
    }

    try {
      const lastTriggerRaw = localStorage.getItem(BACKUP_COOLDOWN_KEY);
      const lastTrigger = lastTriggerRaw ? Number(lastTriggerRaw) : 0;
      if (Number.isFinite(lastTrigger) && Date.now() - lastTrigger < BACKUP_TRIGGER_COOLDOWN_MS) {
        return;
      }
      localStorage.setItem(BACKUP_COOLDOWN_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors (e.g. private browsing restrictions)
    }

    this.backupTriggered = true;

    // Silent background call: no loader, no alerts, does not block the UI
    this.http.post<ResponseDto>(`${this.constant.pdfUrl}backup/run`, {}, { headers }).subscribe({
      next: (response: ResponseDto) => {
        const updatedBackup = response?.responseObject?.lastBackup as LastBackupInfo | undefined;
        if (response?.isSuccess && updatedBackup?.completed_at) {
          this.lastBackup$.next(updatedBackup);
        }
      },
      error: () => {
        // Fail silently; cooldown avoids spamming retries
      }
    });
  }

  clear(): void {
    this.inFlight = false;
    this.backupTriggered = false;
    this.loading$.next(false);
    this.data$.next(null);
    this.error$.next(null);
    this.lastBackup$.next(null);
    this.backupLoaded$.next(false);
  }
}
