import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { TenantMiddleware } from './common/tenant.middleware';
import { SettingsService } from './settings/settings.service';
import { BookingService } from './booking/booking.service';
import { SessionsService } from './sessions/sessions.service';
import { CoachesService } from './coaches/coaches.service';
import { MembersService } from './members/members.service';
import { CatalogService } from './catalog/catalog.service';
import { OrdersService } from './orders/orders.service';
import { StaffService } from './staff/staff.service';
import { ContractsService } from './contracts/contracts.service';
import { AdminController, MemberController } from './api.controller';
import { HealthController } from './health.controller';
import { NotImplementedPaymentProvider, PAYMENT_PROVIDER } from './payment/payment-provider';

@Module({
  imports: [PrismaModule],
  controllers: [HealthController, MemberController, AdminController],
  providers: [
    SettingsService,
    BookingService,
    SessionsService,
    CoachesService,
    MembersService,
    CatalogService,
    OrdersService,
    StaffService,
    ContractsService,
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
