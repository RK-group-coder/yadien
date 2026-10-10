import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { BookingService } from './booking/booking.service';
import { SessionsService, CreateSessionInput } from './sessions/sessions.service';
import { CoachesService } from './coaches/coaches.service';
import { MembersService } from './members/members.service';
import { CatalogService } from './catalog/catalog.service';
import { OrdersService } from './orders/orders.service';
import { StaffService } from './staff/staff.service';
import { ContractsService } from './contracts/contracts.service';
import { MemberAuthGuard, StaffAuthGuard } from './common/auth.guards';
import { MemberId, StaffId, TenantId } from './common/request-context';
import { badRequest, requireUuid } from './common/errors';

/** Member-facing endpoints. All require X-Tenant-Id; booking ones also X-Member-Id. */
@Controller()
export class MemberController {
  constructor(
    private readonly bookings: BookingService,
    private readonly sessions: SessionsService,
    private readonly coaches: CoachesService,
    private readonly members: MembersService,
    private readonly catalog: CatalogService,
    private readonly orders: OrdersService,
    private readonly contracts: ContractsService,
  ) {}

  /** Course categories of the tenant (category tabs). */
  @Get('course-categories')
  categories(@TenantId() tenantId: string) {
    return this.catalog.categories(tenantId);
  }

  /** Branch name + effective booking rules (booking window, cancel deadline, timezone). */
  @Get('branches/:branchId')
  branch(@TenantId() tenantId: string, @Param('branchId') branchId: string) {
    return this.catalog.branch(tenantId, requireUuid(branchId, 'branchId'));
  }

  /** Bookable sessions; `?date=YYYY-MM-DD` limits to one day in the branch timezone. */
  @Get('branches/:branchId/sessions')
  listSessions(@TenantId() tenantId: string, @Param('branchId') branchId: string, @Query('date') date?: string) {
    return this.sessions.listBookable(tenantId, requireUuid(branchId, 'branchId'), date);
  }

  /** Active coaches assigned to the branch with the categories they teach. */
  @Get('branches/:branchId/coaches')
  listCoaches(@TenantId() tenantId: string, @Param('branchId') branchId: string, @Query('categoryId') categoryId?: string) {
    return this.coaches.listAtBranch(
      tenantId,
      requireUuid(branchId, 'branchId'),
      categoryId ? requireUuid(categoryId, 'categoryId') : undefined,
    );
  }

  @Get('branches/:branchId/available-coaches')
  availableCoaches(
    @TenantId() tenantId: string,
    @Param('branchId') branchId: string,
    @Query('startAt') startAt: string,
    @Query('minutes') minutes?: string,
    @Query('categoryId') categoryId?: string,
  ) {
    const start = new Date(startAt);
    if (!startAt || Number.isNaN(start.getTime())) throw badRequest('INVALID_INPUT', 'startAt must be ISO-8601');
    const mins = minutes ? Number(minutes) : 60;
    if (!Number.isInteger(mins) || mins <= 0 || mins > 600) throw badRequest('INVALID_INPUT', 'minutes must be 1..600');
    return this.coaches.available(
      tenantId,
      requireUuid(branchId, 'branchId'),
      start,
      mins,
      categoryId ? requireUuid(categoryId, 'categoryId') : undefined,
    );
  }

  @Get('me')
  @UseGuards(MemberAuthGuard)
  me(@TenantId() tenantId: string, @MemberId() memberId: string) {
    return this.members.me(tenantId, memberId);
  }

  /** Home summary: memberships with this month's quota usage, wallets, upcoming count. */
  @Get('me/summary')
  @UseGuards(MemberAuthGuard)
  summary(@TenantId() tenantId: string, @MemberId() memberId: string, @Query('branchId') branchId?: string) {
    return this.members.summary(tenantId, memberId, branchId ? requireUuid(branchId, 'branchId') : undefined);
  }

  /** The member's bookings: upcoming (with cancel deadline) and recent history. */
  @Get('me/bookings')
  @UseGuards(MemberAuthGuard)
  myBookings(@TenantId() tenantId: string, @MemberId() memberId: string) {
    return this.members.bookings(tenantId, memberId);
  }

  @Post('bookings')
  @UseGuards(MemberAuthGuard)
  async book(
    @TenantId() tenantId: string,
    @MemberId() memberId: string,
    @Body() body: any,
    @Headers('idempotency-key') idemKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const input = BookingService.parseBookInput(body, idemKey);
    requireUuid(input.sessionId, 'sessionId');
    if (input.paymentSource === 'WALLET') requireUuid(input.walletId, 'walletId');
    else requireUuid(input.membershipId, 'membershipId');
    const r = await this.bookings.book(tenantId, memberId, input);
    res.status(r.replayed ? 200 : 201);
    if (r.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return r.booking;
  }

  @Post('bookings/:id/cancel')
  @HttpCode(200)
  @UseGuards(MemberAuthGuard)
  cancel(@TenantId() tenantId: string, @MemberId() memberId: string, @Param('id') id: string) {
    return this.bookings.cancelByMember(tenantId, memberId, requireUuid(id, 'id'));
  }

  // ---------- 館內點餐（預約取餐） ----------

  /** Café menu of the branch + pickup slots open now. */
  @Get('branches/:branchId/menu')
  menu(@TenantId() tenantId: string, @Param('branchId') branchId: string) {
    return this.orders.menu(tenantId, requireUuid(branchId, 'branchId'));
  }

  @Get('me/orders')
  @UseGuards(MemberAuthGuard)
  myOrders(@TenantId() tenantId: string, @MemberId() memberId: string) {
    return this.orders.mine(tenantId, memberId);
  }

  @Post('orders')
  @UseGuards(MemberAuthGuard)
  async placeOrder(
    @TenantId() tenantId: string,
    @MemberId() memberId: string,
    @Body() body: any,
    @Headers('idempotency-key') idemKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const input = OrdersService.parsePlaceInput(body, idemKey);
    requireUuid(input.branchId, 'branchId');
    input.items.forEach((it) => requireUuid(it.menuItemId, 'menuItemId'));
    const r = await this.orders.place(tenantId, memberId, input);
    res.status(r.replayed ? 200 : 201);
    if (r.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return r.order;
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  @UseGuards(MemberAuthGuard)
  cancelOrder(@TenantId() tenantId: string, @MemberId() memberId: string, @Param('id') id: string) {
    return this.orders.cancelByMember(tenantId, memberId, requireUuid(id, 'id'));
  }

  // ---------- 會員檔案・合約 ----------

  /** 會員檔案: profile, memberships with the contract terms that apply to each, and the general member rules. */
  @Get('me/profile')
  @UseGuards(MemberAuthGuard)
  profile(@TenantId() tenantId: string, @MemberId() memberId: string) {
    return this.contracts.profile(tenantId, memberId);
  }
}

/** Staff endpoints (no UI in this slice). */
@Controller('admin')
@UseGuards(StaffAuthGuard)
export class AdminController {
  constructor(
    private readonly bookings: BookingService,
    private readonly sessions: SessionsService,
    private readonly orders: OrdersService,
    private readonly staff: StaffService,
    private readonly contracts: ContractsService,
  ) {}

  /** The signed-in staff member (role, branches) for the in-store page. */
  @Get('me')
  me(@TenantId() tenantId: string, @StaffId() staffId: string) {
    return this.staff.me(tenantId, staffId);
  }

  /** 今日課表：a day's sessions (any status) with their rosters. */
  @Get('branches/:branchId/sessions')
  daySessions(@TenantId() tenantId: string, @Param('branchId') branchId: string, @Query('date') date?: string) {
    return this.staff.daySessions(tenantId, requireUuid(branchId, 'branchId'), date);
  }

  @Post('sessions')
  createSession(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: CreateSessionInput) {
    for (const f of ['branchId', 'courseId', 'coachId', 'roomId'] as const) requireUuid(body?.[f], f);
    return this.sessions.create(tenantId, staffId, body);
  }

  /** 停課 */
  @Post('sessions/:id/cancel')
  @HttpCode(200)
  async cancelSession(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string) {
    return this.bookings.cancelSession(tenantId, requireUuid(id, 'id'));
  }

  /** 核銷 */
  @Post('bookings/:id/redeem')
  @HttpCode(200)
  redeem(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string) {
    return this.bookings.redeem(tenantId, staffId, requireUuid(id, 'id'));
  }

  /** 櫃台：某日（預設今天）要取餐的訂單 */
  @Get('branches/:branchId/orders')
  counterOrders(@TenantId() tenantId: string, @Param('branchId') branchId: string, @Query('date') date?: string) {
    return this.orders.listForCounter(tenantId, requireUuid(branchId, 'branchId'), date);
  }

  /** 製作完成 */
  @Post('orders/:id/ready')
  @HttpCode(200)
  orderReady(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.orders.markReady(tenantId, requireUuid(id, 'id'));
  }

  /** 已取餐（櫃台收款） */
  @Post('orders/:id/pick-up')
  @HttpCode(200)
  orderPickedUp(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.orders.markPickedUp(tenantId, requireUuid(id, 'id'));
  }

  // ---------- 合約設定 ----------

  /** General member rules + every pass plan, each with its current terms and version history. */
  @Get('contracts')
  listContracts(@TenantId() tenantId: string, @StaffId() staffId: string) {
    return this.contracts.listForStaff(tenantId, staffId);
  }

  @Get('contracts/:id')
  contract(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.contracts.getVersion(tenantId, requireUuid(id, 'id'));
  }

  /** Publish new terms as the next version (needs the contracts.manage permission). */
  @Post('contracts')
  publishContract(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    const input = ContractsService.parsePublishInput(body);
    if (input.passPlanId) requireUuid(input.passPlanId, 'passPlanId');
    return this.contracts.publish(tenantId, staffId, input);
  }
}
