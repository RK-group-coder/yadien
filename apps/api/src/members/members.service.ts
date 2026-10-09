import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class MembersService {
  constructor(private readonly prisma: PrismaService) {}

  /** The member's own profile + payment sources (used by the web page to pick a source). */
  async me(tenantId: string, memberId: string) {
    const db = this.prisma.db;
    const [member, wallets, memberships, bookings] = await Promise.all([
      db.member.findFirst({ where: { id: memberId, tenantId }, select: { id: true, name: true, phone: true, status: true } }),
      db.memberWallet.findMany({
        where: { tenantId, memberId, balance: { gt: 0 }, expiresAt: { gt: new Date() } },
        include: { ticketType: { select: { name: true, categoryId: true } } },
        orderBy: { expiresAt: 'asc' },
      }),
      db.membership.findMany({
        where: { tenantId, memberId, status: 'ACTIVE' },
        include: { passPlan: { select: { name: true, code: true } } },
      }),
      db.booking.findMany({ where: { tenantId, memberId, status: 'BOOKED' }, orderBy: { createdAt: 'desc' }, take: 50 }),
    ]);
    return { member, wallets, memberships, bookings };
  }
}
