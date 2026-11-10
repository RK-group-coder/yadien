import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import { StaffAuthGuard } from "../common/auth.guards";
import { StaffId, TenantId } from "../common/request-context";
import { SalesService } from "./sales.service";

@Controller("sales/branches/:branchId")
@UseGuards(StaffAuthGuard)
export class SalesController {
  constructor(private readonly sales: SalesService) {}
  @Get() workspace(
    @TenantId() t: string,
    @StaffId() s: string,
    @Param("branchId") b: string,
  ) {
    return this.sales.workspace(t, s, b);
  }
  @Post("leads") create(
    @TenantId() t: string,
    @StaffId() s: string,
    @Param("branchId") b: string,
    @Body() x: Record<string, unknown>,
  ) {
    return this.sales.createLead(t, s, b, x);
  }
  @Post("customers/:id/tracking") track(
    @TenantId() t: string,
    @StaffId() s: string,
    @Param("branchId") b: string,
    @Param("id") id: string,
  ) {
    return this.sales.trackCustomer(t, s, b, id);
  }
  @Patch("leads/:id") update(
    @TenantId() t: string,
    @StaffId() s: string,
    @Param("branchId") b: string,
    @Param("id") id: string,
    @Body() x: Record<string, unknown>,
  ) {
    return this.sales.updateLead(t, s, b, id, x);
  }
  @Post("leads/:id/contacts") contact(
    @TenantId() t: string,
    @StaffId() s: string,
    @Param("branchId") b: string,
    @Param("id") id: string,
    @Body() x: Record<string, unknown>,
  ) {
    return this.sales.contact(t, s, b, id, x);
  }
  @Post("leads/:id/visits") visit(
    @TenantId() t: string,
    @StaffId() s: string,
    @Param("branchId") b: string,
    @Param("id") id: string,
    @Body() x: Record<string, unknown>,
  ) {
    return this.sales.visit(t, s, b, id, x);
  }
  @Post("leads/:id/attachments") attach(
    @TenantId() t: string,
    @StaffId() s: string,
    @Param("branchId") b: string,
    @Param("id") id: string,
    @Body() x: Record<string, unknown>,
  ) {
    return this.sales.attach(t, s, b, id, x);
  }
  @Get("attachments/:id") async file(
    @TenantId() t: string,
    @StaffId() s: string,
    @Param("branchId") b: string,
    @Param("id") id: string,
    @Res() res: Response,
  ) {
    const f = await this.sales.attachment(t, s, b, id);
    res.setHeader("Content-Type", f.mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    );
    res.send(Buffer.from(f.data));
  }
  @Post("requests") request(
    @TenantId() t: string,
    @StaffId() s: string,
    @Param("branchId") b: string,
    @Body() x: Record<string, unknown>,
  ) {
    return this.sales.request(t, s, b, x);
  }
  @Post("requests/:id/review") review(
    @TenantId() t: string,
    @StaffId() s: string,
    @Param("branchId") b: string,
    @Param("id") id: string,
    @Body() x: Record<string, unknown>,
  ) {
    return this.sales.review(t, s, b, id, x);
  }
  @Post("requests/:id/read") read(
    @TenantId() t: string,
    @StaffId() s: string,
    @Param("branchId") b: string,
    @Param("id") id: string,
  ) {
    return this.sales.read(t, s, b, id);
  }
  @Post("agreements/preview") preview(
    @TenantId() t: string,
    @StaffId() s: string,
    @Param("branchId") b: string,
    @Body() x: Record<string, unknown>,
  ) {
    return this.sales.preview(t, s, b, x);
  }
  @Post("agreements") sign(
    @TenantId() t: string,
    @StaffId() s: string,
    @Param("branchId") b: string,
    @Body() x: Record<string, unknown>,
  ) {
    return this.sales.sign(t, s, b, x);
  }
  @Get("agreements/:id") agreement(
    @TenantId() t: string,
    @StaffId() s: string,
    @Param("branchId") b: string,
    @Param("id") id: string,
  ) {
    return this.sales.agreement(t, s, b, id);
  }
}
