import { Component, OnDestroy, OnInit } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { NotificationService } from '../../services/notification.service';
import { NotificationBellComponent } from './notification-bell/notification-bell.component';

@Component({
  selector: 'app-nav-bar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, NotificationBellComponent],
  templateUrl: './nav-bar.component.html',
  styleUrl: './nav-bar.component.css'
})
export class NavBarComponent implements OnInit, OnDestroy {
  private routerSub?: Subscription;
  private refreshIntervalId?: ReturnType<typeof setInterval>;

  constructor(
    private route: Router,
    private notificationService: NotificationService
  ) {}

  ngOnInit(): void {
    this.notificationService.refresh();
    this.routerSub = this.route.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe(() => {
        this.notificationService.refresh();
      });
    this.refreshIntervalId = setInterval(() => {
      this.notificationService.refresh();
    }, 3 * 60 * 1000);
  }

  ngOnDestroy(): void {
    this.routerSub?.unsubscribe();
    if (this.refreshIntervalId) {
      clearInterval(this.refreshIntervalId);
    }
  }

  logout() {
    this.notificationService.clear();
    localStorage.removeItem('token');
    this.route.navigateByUrl('/login');
  }
}
