import { Routes } from '@angular/router';
import { LoginComponent } from './login/login.component';
import { CustomerManagerComponent } from './customer-manager/customer-manager.component';
import { CustomerComponent } from './customer-manager/customer/customer.component';
import { CustomerInfoComponent } from './customer-manager/customer-info/customer-info.component';
import { OrderComponent } from './customer-manager/order/order.component';
import { OrderDetailsComponent } from './customer-manager/order-details/order-details.component';
import { AddOrderComponent } from './customer-manager/add-order/add-order.component';
import { MeasurementComponent } from './customer-manager/measurement/measurement.component';
import { MeasurementDetailComponent } from './customer-manager/measurement-detail/measurement-detail.component';
import { SiteHomePageComponent } from './site-home-page/site-home-page.component';
import { OrderNotificationComponent } from './customer-manager/order-notification/order-notification.component';
import { DailyOrderComponent } from './customer-manager/daily-order/daily-order.component';
import { DailyWorkComponent } from './customer-manager/daily-work/daily-work.component';
import { CustomerAddComponent } from './customer-add/customer-add.component';
import { PublicOrderComponent } from './public-order/public-order.component';
import { ApprovalsComponent } from './customer-manager/approvals/approvals.component';
import { ApprovalDetailComponent } from './customer-manager/approvals/approval-detail.component';
import { EmployeePortalComponent } from './employee-portal/employee-portal.component';

export const routes: Routes = [
    {path: 'customer-add',component: CustomerAddComponent},
    {path: 'place-order',component: PublicOrderComponent},
    {path: 'employee',component: EmployeePortalComponent},
    {path: 'employee/:id',component: EmployeePortalComponent},
    {path:'',component:SiteHomePageComponent},
    {path:'login',component:LoginComponent},
    {path:'customer-manager',component:CustomerManagerComponent,children:[
        {path:'',component:CustomerComponent},
        {path:'customer-info/:id',component:CustomerInfoComponent},
        {path:'order',component:OrderComponent},
        {path:'order-info/:id',component:OrderDetailsComponent},
        {path:'add-order',component:AddOrderComponent},
        {path:'approvals',component:ApprovalsComponent},
        {path:'approvals/:id',component:ApprovalDetailComponent},
        {path:'measurement',component:MeasurementComponent},
        {path:'measurement-detail/:id',component:MeasurementDetailComponent},
        {path:'notification',component:OrderNotificationComponent},
        {path:'daily-order',component:DailyOrderComponent},
        {path:'daily-work',component:DailyWorkComponent}
    ]}
];
