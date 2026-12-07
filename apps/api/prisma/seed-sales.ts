/** Additive local demo identities only. Never resets members, contracts or existing roles. */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { IDS } from "./seed-ids";
const db = new PrismaClient();
async function main() {
  const tenantId = IDS.bodyTenant,
    branchId = IDS.bodyBranch;
  if (!(await db.branch.findFirst({ where: { tenantId, id: branchId } })))
    throw new Error("Run the normal local setup first: demo branch not found.");
  for (const row of [
    {
      id: "11111111-1111-4111-8111-1111111111c2",
      name: "銷售專員（示範）",
      role: "銷售專員",
      email: "sales-demo@athens.local",
      permissions: ["sales.workspace"],
    },
    {
      id: "11111111-1111-4111-8111-1111111111c3",
      name: "主管（示範）",
      role: "銷售主管",
      email: "sales-manager-demo@athens.local",
      permissions: [
        "sales.workspace",
        "sales.approve",
        "traffic.view",
        "sales.view",
      ],
    },
  ]) {
    const role = await db.role.upsert({
      where: { tenantId_name: { tenantId, name: row.role } },
      create: { tenantId, name: row.role, permissions: row.permissions },
      update: {},
    });
    const staff = await db.staff.upsert({
      where: { tenantId_email: { tenantId, email: row.email } },
      create: {
        id: row.id,
        tenantId,
        name: row.name,
        email: row.email,
        roleId: role.id,
      },
      update: {},
    });
    await db.staffBranch.upsert({
      where: { staffId_branchId: { staffId: staff.id, branchId } },
      create: { tenantId, staffId: staff.id, branchId },
      update: {},
    });
    console.log(
      `${row.name}: http://localhost:5008/${row.role === "銷售專員" ? "sales" : "manager"}?staff=${staff.id}`,
    );
  }
}
main().finally(() => db.$disconnect());
