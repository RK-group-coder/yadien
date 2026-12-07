import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { badRequest, notFound } from '../common/errors';
import { CoachWorkspaceService } from './coach-workspace.service';

const KINDS = { avatar: 'AVATAR', photo: 'PHOTO' } as const;
const MAX_BYTES = 2 * 1024 * 1024;

function sniff(data: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (data[0] === 255 && data[1] === 216 && data[2] === 255) return 'image/jpeg';
  if (data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

/** A coach can only replace their own photos; reads are public (the member app shows them to everyone). */
@Injectable()
export class CoachImageService {
  constructor(private readonly prisma: PrismaService, private readonly workspace: CoachWorkspaceService) {}

  async upload(tenantId: string, staffId: string, body: unknown) {
    const input = (body ?? {}) as Record<string, unknown>;
    const kind = KINDS[input.kind as keyof typeof KINDS];
    if (!kind) throw badRequest('INVALID_INPUT', '照片類型需為 avatar 或 photo');
    const encoded = typeof input.base64 === 'string' ? input.base64 : '';
    if (!encoded || encoded.length > 2_800_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw badRequest('INVALID_FILE', '照片檔案無法讀取，請重新選擇。');
    const data = Buffer.from(encoded, 'base64');
    if (data.length < 8) throw badRequest('INVALID_FILE', '照片檔案無法讀取，請重新選擇。');
    if (data.length > MAX_BYTES) throw badRequest('FILE_TOO_LARGE', '照片須為 2 MB 以內。');
    const mime = sniff(data);
    if (!mime) throw badRequest('UNSUPPORTED_FILE', '只接受 JPEG、PNG 或 WebP 照片。');

    const coach = await this.workspace.identity(tenantId, staffId);
    const db = this.prisma.db;
    const replaced = await db.coachImage.updateMany({ where: { tenantId, coachId: coach.id, kind }, data: { mime, data } });
    if (!replaced.count) await db.coachImage.create({ data: { tenantId, coachId: coach.id, kind, mime, data } });
    // Relative URL: the web app serves it through its /coach-photos proxy, so every page that renders avatarUrl/photoUrl keeps working.
    const url = `/coach-photos/${tenantId}/${coach.id}/${input.kind as string}?v=${Date.now()}`;
    await db.coach.update({ where: { id: coach.id, tenantId }, data: kind === 'AVATAR' ? { avatarUrl: url } : { photoUrl: url } });
    return { kind: input.kind, url };
  }

  async read(tenantId: string, coachId: string, kind: string) {
    const k = KINDS[kind as keyof typeof KINDS];
    if (!k) throw notFound('IMAGE_NOT_FOUND');
    const row = await this.prisma.db.coachImage.findFirst({ where: { tenantId, coachId, kind: k }, select: { mime: true, data: true } });
    if (!row) throw notFound('IMAGE_NOT_FOUND');
    return row;
  }
}
