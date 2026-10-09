import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { BookingService } from './booking/booking.service';
import { SessionsService, CreateSessionInput } from './sessions/sessions.service';
import { CoachesService } from './coaches/coaches.service';
import { MembersService } from './members/members.service';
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
  ) {}

  @Get('branches/:branchId/sessions')
  listSessions(@TenantId() tenantId: string, @Param('branchId') branchId: string) {
    return this.sessions.listBookable(tenantId, requireUuid(branchId, 'branchId'));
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
}

/** Staff endpoints (no UI in this slice). */
@Controller('admin')
@UseGuards(StaffAuthGuard)
export class AdminController {
  constructor(
    private readonly bookings: BookingService,
    private readonly sessions: SessionsService,
  ) {}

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
}
