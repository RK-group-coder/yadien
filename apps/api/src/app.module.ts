import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { TenantMiddleware } from './common/tenant.middleware';
import { SettingsService } from './settings/settings.service';
import { BookingService } from './booking/booking.service';
import { SessionsService } from './sessions/sessions.service';
import { CoachesService } from './coaches/coaches.service';
import { CoachWorkspaceService } from './coaches/coach-workspace.service';
import { CoachPayrollService } from './coaches/coach-payroll.service';
import { CoachImageService } from './coaches/coach-image.service';
import { CoachWorkspaceController, CoachPayrollController, CoachImageController } from './coaches/coach-workspace.controller';
import { MembersService } from './members/members.service';
import { CatalogService } from './catalog/catalog.service';
import { OrdersService } from './orders/orders.service';
import { StaffService } from './staff/staff.service';
import { ContractsService } from './contracts/contracts.service';
import { CoursesService } from './courses/courses.service';
import { VisitsService } from './visits/visits.service';
import { AccountsService } from './accounts/accounts.service';
import { PosService } from './pos/pos.service';
import { MemberAdminService } from './member-admin/member-admin.service';
import { MarketingService } from './marketing/marketing.service';
import { AutomationService } from './automation/automation.service';
import { AdminController, MemberController } from './api.controller';
import { HealthController } from './health.controller';
import { SalesController } from './sales/sales.controller';
import { SalesService } from './sales/sales.service';
import { NotImplementedPaymentProvider, PAYMENT_PROVIDER } from './payment/payment-provider';

@Module({
  imports: [PrismaModule],
  controllers: [HealthController, MemberController, AdminController, SalesController, CoachWorkspaceController, CoachPayrollController, CoachImageController],
  providers: [
    CoachWorkspaceService,
    CoachImageService,
    CoachPayrollService,
    SalesService,
    SettingsService,
    BookingService,
    SessionsService,
    CoachesService,
    MembersService,
    CatalogService,
    OrdersService,
    StaffService,
    ContractsService,
    CoursesService,
    VisitsService,
    AccountsService,
    PosService,
    MemberAdminService,
    MarketingService,
    AutomationService,
    { provide: PAYMENT_PROVIDER, useClass: NotImplementedPaymentProvider },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(TenantMiddleware)
      .exclude({ path: 'health', method: RequestMethod.GET })
      .forRoutes('*path');
  }
}
