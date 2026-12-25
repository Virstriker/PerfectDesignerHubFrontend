import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router, RouterModule, RouterOutlet } from '@angular/router';
import { Subscription } from 'rxjs';
import { LastBackupInfo } from '../interfaces/notification';
import { NotificationService } from '../services/notification.service';
import { NavBarComponent } from './nav-bar/nav-bar.component';

@Component({
  selector: 'app-customer-manager',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterModule, NavBarComponent],
  templateUrl: './customer-manager.component.html',
  styleUrl: './customer-manager.component.css'
})
export class CustomerManagerComponent implements OnInit, OnDestroy {
  backupLoading = false;
  lastBackupAt: string | null = null;
  lastBackupTooltip = '';
  backupStatusLoaded = false;

  private subscriptions = new Subscription();

  constructor(
    private route: Router,
    private notificationService: NotificationService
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

      this.subscriptions.add(
        this.notificationService.backupLoaded$.subscribe((loaded) => {
          this.backupStatusLoaded = loaded;
        })
      );
      this.subscriptions.add(
        this.notificationService.loading$.subscribe((loading) => {
          this.backupLoading = loading;
        })
      );
      this.subscriptions.add(
        this.notificationService.lastBackup$.subscribe((latest: LastBackupInfo | null) => {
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
        })
      );
    } else {
      this.route.navigateByUrl('/login');
    }
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  loadBackupStatus(): void {
    this.notificationService.refresh();
  }

  private decodeToken(token: string): any {
    try {
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(
        atob(base64)
          .split('')
          .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );

      return JSON.parse(jsonPayload);
    } catch (error) {
      console.error('Invalid token', error);
      return null;
    }
  }
}
