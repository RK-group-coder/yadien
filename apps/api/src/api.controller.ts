import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { BookingService } from './booking/booking.service';
import { SessionsService, CreateSessionInput } from './sessions/sessions.service';
import { CoachesService } from './coaches/coaches.service';
import { MembersService } from './members/members.service';
import { CatalogService } from './catalog/catalog.service';
import { OrdersService } from './orders/orders.service';
import { StaffService } from './staff/staff.service';
import { ContractsService } from './contracts/contracts.service';
import { CoursesService } from './courses/courses.service';
import { AccountsService } from './accounts/accounts.service';
import { PosService } from './pos/pos.service';
import { MemberAdminService } from './member-admin/member-admin.service';
import { VisitsService } from './visits/visits.service';
import { MarketingService } from './marketing/marketing.service';
import { AutomationService } from './automation/automation.service';
import { SettingsService } from './settings/settings.service';
import { requirePermission, requireStaffBranch } from './common/permissions';
import { PrismaService } from './prisma/prisma.service';
import { AdminWorkspaceGuard, MemberAuthGuard, StaffAuthGuard } from './common/auth.guards';
import { MemberId, StaffId, TenantId } from './common/request-context';
import { badRequest, notFound, requireUuid } from './common/errors';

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
    private readonly marketing: MarketingService,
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

  // ---------- 通知・輪播 ----------

  @Get('me/notifications')
  @UseGuards(MemberAuthGuard)
  inbox(@TenantId() tenantId: string, @MemberId() memberId: string) {
    return this.marketing.inbox(tenantId, memberId);
  }

  @Post('me/notifications/:id/read')
  @HttpCode(200)
  @UseGuards(MemberAuthGuard)
  markRead(@TenantId() tenantId: string, @MemberId() memberId: string, @Param('id') id: string) {
    return this.marketing.markRead(tenantId, memberId, requireUuid(id, 'id'));
  }

  /** App 首頁輪播 (live now) */
  @Get('banners')
  banners(@TenantId() tenantId: string) {
    return this.marketing.liveBanners(tenantId);
  }
}

/** Staff endpoints (the in-store page /staff). */
@Controller('admin')
@UseGuards(StaffAuthGuard, AdminWorkspaceGuard)
export class AdminController {
  constructor(
    private readonly bookings: BookingService,
    private readonly sessions: SessionsService,
    private readonly orders: OrdersService,
    private readonly staff: StaffService,
    private readonly contracts: ContractsService,
    private readonly courses: CoursesService,
    private readonly visits: VisitsService,
    private readonly settings: SettingsService,
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
    private readonly pos: PosService,
    private readonly memberAdmin: MemberAdminService,
    private readonly marketing: MarketingService,
    private readonly automation: AutomationService,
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

  /** 後台取消預約（不受取消期限限制，點數／堂數退回） */
  @Post('bookings/:id/cancel')
  @HttpCode(200)
  async staffCancelBooking(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string) {
    const bookingId = requireUuid(id, 'id');
    const b = await this.prisma.db.booking.findFirst({ where: { id: bookingId, tenantId }, select: { branchId: true } });
    if (!b) throw notFound('BOOKING_NOT_FOUND');
    await requirePermission(this.prisma.db, tenantId, staffId, 'booking.proxy');
    await requireStaffBranch(this.prisma.db, tenantId, staffId, b.branchId);
    return this.bookings.cancelByStaff(tenantId, bookingId);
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

  /** Publish new terms as the next version (contract administrator or sales manager). */
  @Post('contracts')
  publishContract(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    const input = ContractsService.parsePublishInput(body);
    if (input.passPlanId) requireUuid(input.passPlanId, 'passPlanId');
    return this.contracts.publish(tenantId, staffId, input);
  }

  // ---------- 課程管理 ----------

  /** Categories → courses (inactive included) + the branch's rooms and coaches, for 課程項目 and 排課 forms. */
  @Get('branches/:branchId/courses')
  courseCatalog(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string) {
    return this.courses.catalog(tenantId, staffId, requireUuid(branchId, 'branchId'));
  }

  @Post('courses')
  createCourse(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    const input = CoursesService.parseCourseInput(body);
    requireUuid(input.categoryId, 'categoryId');
    return this.courses.createCourse(tenantId, staffId, input);
  }

  @Patch('courses/:id')
  updateCourse(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string, @Body() body: any) {
    const patch = CoursesService.parseCourseInput(body, true);
    if (patch.categoryId !== undefined) requireUuid(patch.categoryId, 'categoryId');
    return this.courses.updateCourse(tenantId, staffId, requireUuid(id, 'id'), patch);
  }

  @Post('course-categories')
  createCategory(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    return this.courses.createCategory(tenantId, staffId, body);
  }

  /** 週課表: sessions of `days` local days from `from` (default today), any status, no rosters. */
  @Get('branches/:branchId/schedule')
  schedule(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string, @Query('from') from?: string, @Query('days') days?: string) {
    return this.courses.schedule(tenantId, staffId, requireUuid(branchId, 'branchId'), from, days === undefined ? 7 : Number(days));
  }

  /** 排課: one class, one weekly slot, or selected weekdays for `repeatWeeks` weeks from the start date. */
  @Post('schedule')
  scheduleSessions(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    const input = CoursesService.parseScheduleInput(body);
    for (const f of ['branchId', 'courseId', 'coachId', 'roomId'] as const) requireUuid(input[f], f);
    return this.courses.createSessions(tenantId, staffId, input);
  }

  @Patch('sessions/:id')
  updateSession(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string, @Body() body: any) {
    const patch = CoursesService.parseSessionPatch(body);
    if (patch.coachId !== undefined) requireUuid(patch.coachId, 'coachId');
    if (patch.roomId !== undefined) requireUuid(patch.roomId, 'roomId');
    return this.courses.updateSession(tenantId, staffId, requireUuid(id, 'id'), patch);
  }

  /** 預約規則: effective values, the brand defaults and this branch's overrides. */
  @Get('branches/:branchId/rules')
  async rules(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string) {
    const b = requireUuid(branchId, 'branchId');
    await requireStaffBranch(this.prisma.db, tenantId, staffId, b);
    return this.settings.rules(tenantId, b);
  }

  @Patch('branches/:branchId/rules')
  async updateRules(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string, @Body() body: any) {
    const b = requireUuid(branchId, 'branchId');
    const { patch, applyToFuture } = SettingsService.parseRulesPatch(body);
    await requirePermission(this.prisma.db, tenantId, staffId, 'courses.manage');
    await requireStaffBranch(this.prisma.db, tenantId, staffId, b);
    return this.settings.updateBranchRules(tenantId, b, patch, applyToFuture);
  }

  // ---------- 教練 ----------

  @Get('branches/:branchId/coaches')
  coachList(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string) {
    return this.courses.coaches(tenantId, staffId, requireUuid(branchId, 'branchId'));
  }

  @Post('branches/:branchId/coaches')
  createCoach(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string, @Body() body: any) {
    return this.courses.createCoach(tenantId, staffId, requireUuid(branchId, 'branchId'), CoursesService.parseCoachInput(body));
  }

  @Patch('coaches/:id')
  updateCoach(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string, @Body() body: any) {
    return this.courses.updateCoach(tenantId, staffId, requireUuid(id, 'id'), CoursesService.parseCoachInput(body, true));
  }

  // ---------- 預約列表・會員清單 ----------

  @Get('branches/:branchId/bookings')
  bookingList(
    @TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string,
    @Query('from') from?: string, @Query('to') to?: string, @Query('by') by?: string, @Query('type') type?: string,
  ) {
    return this.staff.bookingList(tenantId, staffId, requireUuid(branchId, 'branchId'), { from, to, by, type });
  }

  /** 匯出會員名單 CSV */
  @Get('member-list.csv')
  async memberCsv(@TenantId() tenantId: string, @StaffId() staffId: string, @Res({ passthrough: true }) res: Response, @Query('q') q?: string, @Query('filter') filter?: string) {
    const csv = await this.memberAdmin.exportCsv(tenantId, staffId, { q, filter });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="members-${new Date().toISOString().slice(0, 10)}.csv"`);
    return csv;
  }

  @Get('member-list')
  memberList(@TenantId() tenantId: string, @Query('q') q?: string, @Query('filter') filter?: string, @Query('page') page?: string) {
    return this.staff.memberList(tenantId, { q, filter, page: page ? Number(page) || 1 : 1 });
  }

  // ---------- 角色與管理帳號 ----------

  @Get('roles')
  roles(@TenantId() tenantId: string, @StaffId() staffId: string) {
    return this.accounts.roles(tenantId, staffId);
  }

  @Post('roles')
  createRole(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    return this.accounts.createRole(tenantId, staffId, AccountsService.parseRole(body));
  }

  @Patch('roles/:id')
  updateRole(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string, @Body() body: any) {
    return this.accounts.updateRole(tenantId, staffId, requireUuid(id, 'id'), AccountsService.parseRole(body, true));
  }

  @Get('staff')
  staffList(@TenantId() tenantId: string, @StaffId() staffId: string) {
    return this.accounts.staffList(tenantId, staffId);
  }

  @Post('staff')
  createStaff(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    return this.accounts.createStaff(tenantId, staffId, AccountsService.parseStaff(body));
  }

  @Patch('staff/:id')
  updateStaff(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string, @Body() body: any) {
    return this.accounts.updateStaff(tenantId, staffId, requireUuid(id, 'id'), AccountsService.parseStaff(body, true));
  }

  // ---------- 銷售・POS ----------

  @Get('pos/catalog')
  posCatalog(@TenantId() tenantId: string, @StaffId() staffId: string) {
    return this.pos.catalog(tenantId, staffId);
  }

  @Post('products')
  createProduct(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    return this.pos.createProduct(tenantId, staffId, PosService.parseProduct(body));
  }

  @Patch('products/:id')
  updateProduct(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string, @Body() body: any) {
    return this.pos.updateProduct(tenantId, staffId, requireUuid(id, 'id'), PosService.parseProduct(body, true));
  }

  @Post('product-categories')
  createProductCategory(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    return this.pos.createProductCategory(tenantId, staffId, body);
  }

  /** 結帳（Idempotency-Key）: first time 201, replay 200 + Idempotent-Replayed. */
  @Post('sales')
  async checkout(
    @TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any,
    @Headers('idempotency-key') key: string | undefined, @Res({ passthrough: true }) res: Response,
  ) {
    const r = await this.pos.checkout(tenantId, staffId, PosService.parseCheckout(body, key));
    res.status(r.replayed ? 200 : 201);
    if (r.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return r.sale;
  }

  @Get('branches/:branchId/sales')
  daySales(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string, @Query('date') date?: string) {
    return this.pos.daySales(tenantId, staffId, requireUuid(branchId, 'branchId'), date);
  }

  // ---------- 會員管理・代約 ----------

  @Get('members/:id')
  memberDetail(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.memberAdmin.detail(tenantId, requireUuid(id, 'id'));
  }

  @Post('members')
  createMember(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    return this.memberAdmin.create(tenantId, staffId, MemberAdminService.parseMember(body));
  }

  @Patch('members/:id')
  updateMember(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string, @Body() body: any) {
    return this.memberAdmin.update(tenantId, staffId, requireUuid(id, 'id'), MemberAdminService.parseMember(body, true));
  }

  /** 請假 */
  @Post('memberships/:id/leave')
  startLeave(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string, @Body() body: any) {
    return this.memberAdmin.startLeave(tenantId, staffId, requireUuid(id, 'id'), body);
  }

  /** 銷假 */
  @Post('memberships/:id/resume')
  @HttpCode(200)
  endLeave(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string) {
    return this.memberAdmin.endLeave(tenantId, staffId, requireUuid(id, 'id'));
  }

  @Get('members/:id/payment-options')
  paymentOptions(@TenantId() tenantId: string, @Param('id') id: string, @Query('sessionId') sessionId?: string) {
    return this.memberAdmin.paymentOptions(tenantId, requireUuid(id, 'id'), requireUuid(sessionId, 'sessionId'));
  }

  /** 代約團課（Idempotency-Key） */
  @Post('bookings')
  async proxyBook(
    @TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any,
    @Headers('idempotency-key') key: string | undefined, @Res({ passthrough: true }) res: Response,
  ) {
    const r = await this.memberAdmin.proxyBook(tenantId, staffId, body, key);
    res.status(r.replayed ? 200 : 201);
    return r.booking;
  }

  /** 約私課：開一堂一對一並替會員預約 */
  @Post('private-bookings')
  async proxyPrivate(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any, @Headers('idempotency-key') key: string | undefined) {
    return (await this.memberAdmin.proxyPrivate(tenantId, staffId, body, key)).booking;
  }

  // ---------- 入館・流量統計 ----------

  @Get('members')
  searchMembers(@TenantId() tenantId: string, @StaffId() staffId: string, @Query('q') q?: string) {
    return this.visits.searchMembers(tenantId, staffId, q ?? '');
  }

  /** 現在館內 */
  @Get('branches/:branchId/visits/inside')
  inside(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string) {
    return this.visits.inside(tenantId, staffId, requireUuid(branchId, 'branchId'));
  }

  /** 櫃台登記入場 */
  @Post('branches/:branchId/visits')
  checkIn(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string, @Body() body: any) {
    return this.visits.checkInAtCounter(tenantId, staffId, requireUuid(branchId, 'branchId'), requireUuid(body?.memberId, 'memberId'));
  }

  /** 離場 */
  @Post('visits/:id/exit')
  @HttpCode(200)
  checkOut(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string) {
    return this.visits.checkOut(tenantId, staffId, requireUuid(id, 'id'));
  }

  @Get('branches/:branchId/traffic/day')
  trafficDay(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string, @Query('date') date?: string) {
    return this.visits.day(tenantId, staffId, requireUuid(branchId, 'branchId'), date);
  }

  @Get('branches/:branchId/traffic/month')
  trafficMonth(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string, @Query('month') month?: string) {
    return this.visits.month(tenantId, staffId, requireUuid(branchId, 'branchId'), month);
  }

  // ---------- 會員欄位・轉讓 ----------

  @Get('member-fields')
  memberFields(@TenantId() tenantId: string) {
    return this.memberAdmin.fieldDefs(tenantId);
  }

  @Post('member-fields')
  createMemberField(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    return this.memberAdmin.createFieldDef(tenantId, staffId, MemberAdminService.parseFieldDef(body));
  }

  @Patch('member-fields/:id')
  updateMemberField(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string, @Body() body: any) {
    return this.memberAdmin.updateFieldDef(tenantId, staffId, requireUuid(id, 'id'), MemberAdminService.parseFieldDef(body, true));
  }

  /** 票券／點數轉讓 */
  @Post('wallets/:id/transfer')
  transferWallet(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string, @Body() body: any) {
    return this.memberAdmin.transferWallet(tenantId, staffId, requireUuid(id, 'id'), body);
  }

  /** 方案轉讓 */
  @Post('memberships/:id/transfer')
  transferMembership(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string, @Body() body: any) {
    return this.memberAdmin.transferMembership(tenantId, staffId, requireUuid(id, 'id'), body);
  }

  // ---------- 系統設定 ----------

  @Get('settings/prefs')
  prefs(@TenantId() tenantId: string) {
    return this.settings.prefs(tenantId);
  }

  @Patch('settings/prefs')
  async updatePrefs(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    await requirePermission(this.prisma.db, tenantId, staffId, 'settings.manage');
    return this.settings.updatePrefs(tenantId, body);
  }

  @Get('branches/:branchId/info')
  branchInfo(@TenantId() tenantId: string, @Param('branchId') branchId: string) {
    return this.settings.branchInfo(tenantId, requireUuid(branchId, 'branchId'));
  }

  @Patch('branches/:branchId/info')
  async updateBranchInfo(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string, @Body() body: any) {
    const id = requireUuid(branchId, 'branchId');
    await requirePermission(this.prisma.db, tenantId, staffId, 'settings.manage');
    await requireStaffBranch(this.prisma.db, tenantId, staffId, id);
    return this.settings.updateBranchInfo(tenantId, id, SettingsService.parseBranchInfo(body));
  }

  /** 立即執行自動化（自動停課・課前提醒・排程通知） */
  @Post('automation/run')
  @HttpCode(200)
  async runAutomation(@TenantId() tenantId: string, @StaffId() staffId: string) {
    await requirePermission(this.prisma.db, tenantId, staffId, 'settings.manage');
    return this.automation.runTenant(tenantId);
  }

  // ---------- 場租 ----------

  @Post('rentals')
  createRental(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    return this.courses.createRental(tenantId, staffId, CoursesService.parseRental(body));
  }

  @Post('rentals/:id/cancel')
  @HttpCode(200)
  cancelRental(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string) {
    return this.courses.cancelRental(tenantId, staffId, requireUuid(id, 'id'));
  }

  // ---------- 行銷與通知 ----------

  @Get('notifications')
  notifications(@TenantId() tenantId: string, @StaffId() staffId: string) {
    return this.marketing.notifications(tenantId, staffId);
  }

  @Post('notifications/preview')
  @HttpCode(200)
  previewAudience(@TenantId() tenantId: string, @Body() body: any) {
    return this.marketing.previewAudience(tenantId, body);
  }

  @Post('notifications')
  createNotification(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    return this.marketing.createNotification(tenantId, staffId, body);
  }

  @Post('notifications/:id/cancel')
  @HttpCode(200)
  cancelNotification(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string) {
    return this.marketing.cancelNotification(tenantId, staffId, requireUuid(id, 'id'));
  }

  @Get('banners')
  banners(@TenantId() tenantId: string, @StaffId() staffId: string) {
    return this.marketing.banners(tenantId, staffId);
  }

  @Post('banners')
  createBanner(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    return this.marketing.createBanner(tenantId, staffId, body);
  }

  @Patch('banners/:id')
  updateBanner(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string, @Body() body: any) {
    return this.marketing.updateBanner(tenantId, staffId, requireUuid(id, 'id'), body);
  }

  @Get('coupons')
  coupons(@TenantId() tenantId: string, @StaffId() staffId: string) {
    return this.marketing.coupons(tenantId, staffId);
  }

  /** POS 結帳前試算折扣碼（不扣使用次數） */
  @Get('coupons/check')
  checkCoupon(@TenantId() tenantId: string, @Query('code') code?: string, @Query('subtotal') subtotal?: string) {
    const n = Number(subtotal ?? 0);
    if (!Number.isFinite(n) || n < 0) throw badRequest('INVALID_INPUT', 'subtotal must be a number');
    return this.marketing.applyCoupon(tenantId, code ?? '', n);
  }

  @Post('coupons')
  createCoupon(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: any) {
    return this.marketing.createCoupon(tenantId, staffId, body);
  }

  @Patch('coupons/:id')
  updateCoupon(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('id') id: string, @Body() body: any) {
    return this.marketing.updateCoupon(tenantId, staffId, requireUuid(id, 'id'), body);
  }
}
