import { Body, Controller, Get, Param, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AdminWorkspaceGuard, StaffAuthGuard } from '../common/auth.guards';
import { StaffId, TenantId } from '../common/request-context';
import { requireUuid } from '../common/errors';
import { CoachWorkspaceService } from './coach-workspace.service';
import { CoachPayrollService } from './coach-payroll.service';
import { CoachImageService } from './coach-image.service';

@Controller('coach')
@UseGuards(StaffAuthGuard)
export class CoachWorkspaceController {
  constructor(private readonly workspace: CoachWorkspaceService, private readonly payroll: CoachPayrollService, private readonly images: CoachImageService) {}

  @Post('photo')
  uploadPhoto(@TenantId() tenantId: string, @StaffId() staffId: string, @Body() body: unknown) { return this.images.upload(tenantId, staffId, body); }

  @Get('me')
  me(@TenantId() tenantId: string, @StaffId() staffId: string) { return this.workspace.me(tenantId, staffId); }

  @Get('branches/:branchId/sessions')
  sessions(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.workspace.sessions(tenantId, staffId, requireUuid(branchId, 'branchId'), from, to);
  }

  @Get('branches/:branchId/students')
  students(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string) {
    return this.workspace.students(tenantId, staffId, requireUuid(branchId, 'branchId'));
  }

  @Get('branches/:branchId/payroll')
  earnings(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string, @Query('month') month?: string) {
    return this.payroll.own(tenantId, staffId, requireUuid(branchId, 'branchId'), month);
  }
}

@Controller('admin/branches/:branchId/coach-payroll')
@UseGuards(StaffAuthGuard, AdminWorkspaceGuard)
export class CoachPayrollController {
  constructor(private readonly payroll: CoachPayrollService) {}

  @Get()
  list(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string, @Query('month') month?: string) {
    return this.payroll.list(tenantId, staffId, requireUuid(branchId, 'branchId'), month);
  }

  @Put(':coachId/rule')
  rule(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string, @Param('coachId') coachId: string, @Body() body: unknown) {
    return this.payroll.updateRule(tenantId, staffId, requireUuid(branchId, 'branchId'), requireUuid(coachId, 'coachId'), body);
  }

  @Post(':coachId/finalize')
  finalize(@TenantId() tenantId: string, @StaffId() staffId: string, @Param('branchId') branchId: string, @Param('coachId') coachId: string, @Body() body: unknown) {
    return this.payroll.finalize(tenantId, staffId, requireUuid(branchId, 'branchId'), requireUuid(coachId, 'coachId'), body);
  }
}

/** Public read: <img> tags cannot send auth headers, and the same photos are already shown to every member. */
@Controller('coach-images')
export class CoachImageController {
  constructor(private readonly images: CoachImageService) {}

  @Get(':coachId/:kind')
  async file(@TenantId() tenantId: string, @Param('coachId') coachId: string, @Param('kind') kind: string, @Res() res: Response) {
    const f = await this.images.read(tenantId, requireUuid(coachId, 'coachId'), kind);
    res.setHeader('Content-Type', f.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(Buffer.from(f.data));
  }
}
