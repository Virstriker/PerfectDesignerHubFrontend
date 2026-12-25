import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router, RouterModule, RouterOutlet } from '@angular/router';
import { constant } from '../constants/constants';
import { ResponseDto } from '../interfaces/customer';
import { NavBarComponent } from "./nav-bar/nav-bar.component";

@Component({
  selector: 'app-customer-manager',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterModule, NavBarComponent],
  templateUrl: './customer-manager.component.html',
  styleUrl: './customer-manager.component.css'
})
export class CustomerManagerComponent implements OnInit, OnDestroy {
  backupLoading = false;
  backupInProgress = false;
  lastBackupAt: string | null = null;
  lastBackupTooltip = '';
  backupStatusLoaded = false;

  private backupPollTimeout?: ReturnType<typeof setTimeout>;

  constructor(
    private route: Router,
    private http: HttpClient,
    private constant: constant
  ) {}

  ngOnInit(): void {
    const token = localStorage.getItem('token');
    if (token) {
      const decodedToken = this.decodeToken(token);
      const currentTime = Math.floor(Date.now() / 1000);

      if (!decodedToken || decodedToken.exp < currentTime) {
        localStorage.removeItem('token');
        this.route.navigateByUrl('/login');
        return;
      }

      this.loadBackupStatus();
    } else {
      this.route.navigateByUrl('/login');
    }
  }

  ngOnDestroy(): void {
    if (this.backupPollTimeout) {
      clearTimeout(this.backupPollTimeout);
    }
  }

  loadBackupStatus(): void {
    const token = localStorage.getItem('token');
    if (!token || this.backupLoading) {
      return;
    }

    if (this.backupPollTimeout) {
      clearTimeout(this.backupPollTimeout);
      this.backupPollTimeout = undefined;
    }

    this.backupLoading = true;
    const headers = new HttpHeaders({
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    });

    this.http.get<ResponseDto>(`${this.constant.pdfUrl}backup/status`, { headers }).subscribe({
      next: (response: ResponseDto) => {
        this.backupLoading = false;
        if (response.isSuccess && response.responseObject) {
          const data = response.responseObject;
          this.backupStatusLoaded = true;
          this.backupInProgress = Boolean(data.inProgress);
          const latest = data.latestBackup || null;
          this.lastBackupAt = latest?.completed_at || null;

          if (latest) {
            const parts: string[] = [];
            if (latest.drive_folder_name) parts.push(`Folder: ${latest.drive_folder_name}`);
            if (latest.table_count !== null && latest.table_count !== undefined) {
              parts.push(`${latest.table_count} tables`);
            }
            if (latest.row_count !== null && latest.row_count !== undefined) {
              parts.push(`${latest.row_count} rows`);
            }
            this.lastBackupTooltip = parts.join(' • ');
          } else {
            this.lastBackupTooltip = 'No completed backup recorded yet';
          }

          if (this.backupInProgress) {
            this.backupPollTimeout = setTimeout(() => this.loadBackupStatus(), 10000);
          }
        }
      },
      error: () => {
        this.backupLoading = false;
      }
    });
  }

  private decodeToken(token: string): any {
    try {
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(atob(base64).split('').map((c) => {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
      }).join(''));

      return JSON.parse(jsonPayload);
    } catch (error) {
      console.error('Invalid token', error);
      return null;
    }
  }
}
