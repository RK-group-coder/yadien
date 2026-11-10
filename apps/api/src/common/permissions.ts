import type { Db } from '../prisma/prisma.service';
import { AppError, unauthorized } from './errors';

/** Every permission a role can hold, with the label shown on 角色與權限. `*` grants everything. */
export const PERMISSIONS = [
  { key: 'coach.workspace', label: '教練個人課表、學員與薪資', group: '教練' },
  { key: 'coach-payroll.manage', label: '教練薪資規則與月結確認', group: '教練' },
  { key: 'sales.workspace', label: '銷售工作區、名單與簽約', group: '銷售' },
  { key: 'sales.approve', label: '館內監測與 TO 降價審核', group: '銷售' },
  { key: 'booking:redeem', label: '報到核銷', group: '櫃台' },
  { key: 'visits.manage', label: '會員入場／離場登記', group: '櫃台' },
  { key: 'booking.proxy', label: '後台代約團課／私課', group: '櫃台' },
  { key: 'pos.sell', label: '銷售結帳（POS、儲值）', group: '櫃台' },
  { key: 'members.manage', label: '新增／編輯會員、請假', group: '會員' },
  { key: 'courses.manage', label: '課程、教練、排課與預約規則', group: '課程' },
  { key: 'traffic.view', label: '查看流量統計', group: '報表' },
  { key: 'sales.view', label: '查看銷售紀錄與日結', group: '報表' },
  { key: 'products.manage', label: '商品設定', group: '設定' },
  { key: 'contracts.manage', label: '發布合約條款', group: '設定' },
  { key: 'marketing.manage', label: '通知、廣告與折扣碼', group: '行銷' },
  { key: 'settings.manage', label: '系統設定與會員欄位', group: '設定' },
  { key: 'accounts.manage', label: '角色與管理帳號', group: '設定' },
] as const;
export type Permission = (typeof PERMISSIONS)[number]['key'];
export const PERMISSION_KEYS = new Set<string>(PERMISSIONS.map((p) => p.key));

export async function staffCan(db: Db, tenantId: string, staffId: string, perm: Permission): Promise<boolean> {
  const s = await db.staff.findFirst({ where: { id: staffId, tenantId }, select: { role: { select: { permissions: true } } } });
  return !!s?.role.permissions.some((p) => p === '*' || p === perm);
}

export async function requirePermission(db: Db, tenantId: string, staffId: string, perm: Permission) {
  if (!(await staffCan(db, tenantId, staffId, perm))) throw new AppError(403, 'FORBIDDEN', `${perm} permission required`);
}

/** The staff member must work at the branch (staff_branch). */
export async function requireStaffBranch(db: Db, tenantId: string, staffId: string, branchId: string) {
  if (typeof branchId !== 'string' || !branchId) throw unauthorized('STAFF_NOT_ASSIGNED_TO_BRANCH');
  const ok = await db.staffBranch.findFirst({ where: { tenantId, staffId, branchId }, select: { branchId: true } });
  if (!ok) throw unauthorized('STAFF_NOT_ASSIGNED_TO_BRANCH');
}
